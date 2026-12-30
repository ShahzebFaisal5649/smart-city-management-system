// Service-request API. `db` is anything with query(text, params) returning { rows }.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { SCHEMA } from "./schema.js";
import { DISTRICTS } from "./districts.js";

const scrypt = promisify(scryptCb);
export const TYPES = ["Road damage", "Street light", "Water supply", "Sewerage", "Garbage collection", "Traffic signal", "Other"];
export const PRIORITIES = ["low", "normal", "high"];
export const STATUSES = ["open", "in progress", "resolved", "closed"];
const ROLES = ["resident", "staff", "admin"];
const WEEK = 7 * 24 * 3600;
// Response targets set by this app, in hours from filing.
export const TARGET_HOURS = { high: 48, normal: 168, low: 336 };
const PHOTO_MAX = 280000; // characters of a base64 JPEG, about 200 KB
const DONE = ["resolved", "closed"];

class Fail extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const sha = (v) => createHash("sha256").update(v).digest("hex");
export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${(await scrypt(password, salt, 64)).toString("hex")}`;
}
async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(":");
  return timingSafeEqual(await scrypt(password, Buffer.from(salt, "hex"), 64), Buffer.from(hash, "hex"));
}
const sameText = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
// Codes people type: no characters that look alike, spaces and case ignored.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newCode = () => [...randomBytes(16)].map((b) => ALPHABET[b % 32]).join("").match(/.{4}/g).join("-");
const codeHash = (v) => sha(String(v).replace(/[^a-z0-9]/gi, "").toUpperCase());
const INVITE_DAYS = 7;
const PAGE = 20;

function text(body, key, min, max) {
  const v = typeof body[key] === "string" ? body[key].trim() : "";
  if (v.length < min || v.length > max) throw new Fail(400, `${key[0].toUpperCase() + key.slice(1)} must be ${min} to ${max} characters.`);
  return v;
}
function pick(value, allowed, label) {
  if (!allowed.includes(value)) throw new Fail(400, `Unknown ${label}.`);
  return value;
}

const ready = new WeakMap();
function migrate(db) {
  if (!ready.has(db)) {
    ready.set(db, (async () => {
      for (const statement of SCHEMA) await db.query(statement);
    })().catch((e) => {
      ready.delete(db);
      throw e;
    }));
  }
  return ready.get(db);
}

async function limit(db, key, max, seconds) {
  const { rows } = await db.query(
    `insert into rate_limits (key, hits, reset_at) values ($1, 1, now() + make_interval(secs => $2))
     on conflict (key) do update set
       hits = case when rate_limits.reset_at < now() then 1 else rate_limits.hits + 1 end,
       reset_at = case when rate_limits.reset_at < now() then excluded.reset_at else rate_limits.reset_at end
     returning hits`,
    [key, seconds]
  );
  if (rows[0].hits > max) throw new Fail(429, "Too many attempts. Please wait a few minutes and try again.");
}

const cookie = (req, value, age) => {
  const secure = (req.headers["x-forwarded-proto"] || "").startsWith("https") ? "; Secure" : "";
  return `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure}`;
};
const tokenOf = (req) => /(?:^|;\s*)session=([a-f0-9]{64})/.exec(req.headers.cookie || "")?.[1];

async function startSession(db, req, res, user) {
  const token = randomBytes(32).toString("hex");
  await db.query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(secs => $3))`, [sha(token), user.id, WEEK]);
  res.setHeader("Set-Cookie", cookie(req, token, WEEK));
}
async function currentUser(db, req) {
  const token = tokenOf(req);
  if (!token) return null;
  const { rows } = await db.query(`select u.id, u.email, u.name, u.role from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()`, [sha(token)]);
  return rows[0] || null;
}

const REQUEST = `select r.id, r.type, r.district, r.title, r.description, r.priority, r.status, r.created_at, r.updated_at,
  r.author_id, a.name as author, r.assignee_id, s.name as assignee, r.landmark, r.shared, r.resolved_at, r.rating,
  r.created_at + make_interval(hours => case r.priority when 'high' then ${TARGET_HOURS.high} when 'low' then ${TARGET_HOURS.low} else ${TARGET_HOURS.normal} end) as due_at,
  exists(select 1 from photos p where p.request_id = r.id) as has_photo,
  (select count(*)::int from supports v where v.request_id = r.id) as supporters
  from requests r join users a on a.id = r.author_id left join users s on s.id = r.assignee_id`;
const isStaff = (u) => u.role === "staff" || u.role === "admin";
const log = (db, requestId, userId, kind, body, internal = false) => db.query(`insert into events (request_id, user_id, kind, body, internal) values ($1, $2, $3, $4, $5)`, [requestId, userId, kind, body, internal]);

function jpeg(value) {
  if (typeof value !== "string" || value.length > PHOTO_MAX || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(value)) throw new Fail(400, "The photo must be a JPEG under 200 KB.");
  return value;
}

async function findRequest(db, id, user) {
  const { rows } = await db.query(`${REQUEST} where r.id = $1`, [id]);
  // residents get the same answer for missing and for other people's requests
  if (!rows[0] || (!isStaff(user) && rows[0].author_id !== user.id)) throw new Fail(404, "Request not found.");
  return rows[0];
}

async function route(db, req, res, path, body) {
  const method = req.method;
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "?").split(",")[0].trim();

  if (path === "session" && method === "GET") return { user: await currentUser(db, req) };
  if (path === "register" && method === "POST") {
    await limit(db, `register:${ip}`, 10, 3600);
    const name = text(body, "name", 2, 60), email = text(body, "email", 5, 120).toLowerCase(), password = text(body, "password", 10, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Fail(400, "Enter a valid email address.");
    const stored = await hashPassword(password);
    if ((await db.query(`select 1 from users where email = $1`, [email])).rows[0]) throw new Fail(409, "An account with that email already exists.");
    let role = "resident", invite = null;
    if (body.code) {
      // ADMIN_CODE only sets up the first administrator. Everyone after that needs a single-use invite.
      const first = process.env.ADMIN_CODE && sameText(String(body.code), process.env.ADMIN_CODE) && !(await db.query(`select 1 from users where role = 'admin' limit 1`)).rows[0];
      if (first) role = "admin";
      else {
        invite = codeHash(body.code);
        const claimed = await db.query(`update invites set used_at = now() where code_hash = $1 and used_at is null and expires_at > now() returning role`, [invite]);
        if (!claimed.rows[0]) throw new Fail(403, "That invite code is not valid, has expired or was already used.");
        role = claimed.rows[0].role;
      }
    }
    const { rows } = await db.query(`insert into users (email, name, password, role) values ($1, $2, $3, $4) on conflict (email) do nothing returning id, email, name, role`, [email, name, stored, role]);
    if (!rows[0]) {
      if (invite) await db.query(`update invites set used_at = null where code_hash = $1`, [invite]);
      throw new Fail(409, "An account with that email already exists.");
    }
    await startSession(db, req, res, rows[0]);
    return { user: rows[0] };
  }
  if (path === "login" && method === "POST") {
    const email = text(body, "email", 3, 120).toLowerCase(), password = text(body, "password", 1, 200);
    await limit(db, `login:${ip}:${email}`, 8, 900);
    const { rows } = await db.query(`select id, email, name, role, password from users where email = $1`, [email]);
    // hash even when the account does not exist so timing does not reveal it
    const ok = rows[0] ? await checkPassword(password, rows[0].password) : (await hashPassword(password), false);
    if (!ok) throw new Fail(401, "Email or password is incorrect.");
    const { password: _, ...user } = rows[0];
    await db.query(`delete from sessions where expires_at < now()`);
    await startSession(db, req, res, user);
    return { user };
  }
  if (path === "logout" && method === "POST") {
    const token = tokenOf(req);
    if (token) await db.query(`delete from sessions where token_hash = $1`, [sha(token)]);
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    return { ok: true };
  }

  if (path === "recover" && method === "POST") {
    const email = text(body, "email", 3, 120).toLowerCase(), code = text(body, "code", 8, 64), next = text(body, "next", 10, 200);
    await limit(db, `recover:${ip}`, 10, 3600);
    await limit(db, `recover-account:${email}`, 10, 3600);
    // one statement, so a code works once
    const { rows } = await db.query(`update users set password = $3, recovery_hash = null where email = $1 and recovery_hash = $2 returning id, email, name, role`, [email, codeHash(code), await hashPassword(next)]);
    if (!rows[0]) throw new Fail(401, "That email and recovery code do not match.");
    await db.query(`delete from sessions where user_id = $1`, [rows[0].id]);
    await startSession(db, req, res, rows[0]);
    return { user: rows[0] };
  }

  // open report counts per district for the public map: numbers only, no names or text
  if (path === "city" && method === "GET") {
    const { rows } = await db.query(`select district, count(*)::int as open from requests where status in ('open', 'in progress') group by district`);
    return { districts: rows };
  }

  const user = await currentUser(db, req);
  if (!user) throw new Fail(401, "Sign in to continue.");

  if (path === "password" && method === "POST") {
    await limit(db, `password:${user.id}`, 6, 900);
    const current = text(body, "current", 1, 200), next = text(body, "next", 10, 200);
    const { rows } = await db.query(`select password from users where id = $1`, [user.id]);
    if (!(await checkPassword(current, rows[0].password))) throw new Fail(403, "Your current password is not correct.");
    await db.query(`update users set password = $2 where id = $1`, [user.id, await hashPassword(next)]);
    await db.query(`delete from sessions where user_id = $1 and token_hash <> $2`, [user.id, sha(tokenOf(req))]);
    return { ok: true };
  }
  if (path === "recovery-code" && method === "POST") {
    await limit(db, `recovery-code:${user.id}`, 6, 900);
    const { rows } = await db.query(`select password from users where id = $1`, [user.id]);
    if (!(await checkPassword(text(body, "current", 1, 200), rows[0].password))) throw new Fail(403, "Your current password is not correct.");
    const code = newCode();
    await db.query(`update users set recovery_hash = $2 where id = $1`, [user.id, codeHash(code)]);
    return { code };
  }
  if (path === "invites" && method === "POST" && user.role === "admin") {
    await limit(db, `invite:${user.id}`, 30, 3600);
    const role = pick(body.role, ["staff", "admin"], "role"), code = newCode();
    await db.query(`insert into invites (code_hash, role, created_by, expires_at) values ($1, $2, $3, now() + make_interval(days => ${INVITE_DAYS}))`, [codeHash(code), role, user.id]);
    return { code, role, days: INVITE_DAYS };
  }
  if (path === "community" && method === "GET") {
    // only what the reporter agreed to share: no author, description or photo
    const { rows } = await db.query(`select r.id, r.type, r.district, r.title, r.landmark, r.status, r.created_at, r.author_id = $1 as mine,
      (select count(*)::int from supports v where v.request_id = r.id) as supporters,
      exists(select 1 from supports v where v.request_id = r.id and v.user_id = $1) as supported
      from requests r where r.shared and r.status in ('open', 'in progress') order by r.created_at desc limit 200`, [user.id]);
    return { requests: rows };
  }
  const backing = /^community\/(\d{1,9})$/.exec(path);
  if (backing && method === "POST") {
    await limit(db, `support:${user.id}`, 60, 3600);
    const id = +backing[1];
    const { rows } = await db.query(`select author_id from requests where id = $1 and shared and status in ('open', 'in progress')`, [id]);
    if (!rows[0]) throw new Fail(404, "Request not found.");
    if (rows[0].author_id === user.id) throw new Fail(400, "This is your own report.");
    if (body.support === false) await db.query(`delete from supports where request_id = $1 and user_id = $2`, [id, user.id]);
    else await db.query(`insert into supports (request_id, user_id) values ($1, $2) on conflict do nothing`, [id, user.id]);
    return { ok: true };
  }
  if (path === "requests" && method === "GET") {
    const { rows } = await db.query(`${REQUEST} ${isStaff(user) ? "" : "where r.author_id = $1"} order by r.created_at desc limit 500`, isStaff(user) ? [] : [user.id]);
    return { requests: rows };
  }
  if (path === "requests" && method === "POST") {
    await limit(db, `create:${user.id}`, 20, 3600);
    const values = [
      user.id,
      pick(body.type, TYPES, "request type"),
      pick(body.district, DISTRICTS, "district"),
      text(body, "title", 5, 120),
      text(body, "description", 10, 2000),
      pick(body.priority || "normal", PRIORITIES, "priority"),
      body.landmark ? text(body, "landmark", 0, 120) : "",
      body.shared === true,
    ];
    const photo = body.photo ? jpeg(body.photo) : null;
    const { rows } = await db.query(`insert into requests (author_id, type, district, title, description, priority, landmark, shared) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, values);
    if (photo) await db.query(`insert into photos (request_id, data) values ($1, $2)`, [rows[0].id, photo]);
    await log(db, rows[0].id, user.id, "created", photo ? "Request filed with a photo" : "Request filed");
    return { id: rows[0].id };
  }
  const one = /^requests\/(\d{1,9})$/.exec(path);
  if (one) {
    const id = +one[1], row = await findRequest(db, id, user);
    if (method === "GET") {
      const { rows } = await db.query(`select e.id, e.kind, e.body, e.internal, e.created_at, u.name as who, u.role from events e left join users u on u.id = e.user_id
        where e.request_id = $1 ${isStaff(user) ? "" : "and not e.internal"} order by e.id`, [id]);
      const photo = row.has_photo ? (await db.query(`select data from photos where request_id = $1`, [id])).rows[0]?.data : null;
      return { request: row, events: rows, photo };
    }
    if (method === "PATCH") {
      const changes = {};
      if (isStaff(user)) {
        if (body.status !== undefined) changes.status = pick(body.status, STATUSES, "status");
        if (body.priority !== undefined) changes.priority = pick(body.priority, PRIORITIES, "priority");
        if (body.assign !== undefined) changes.assignee_id = body.assign ? user.id : null;
      } else {
        // a resident may close their own report, reopen a finished one, or rate the work done on it
        const only = Object.keys(body).length === 1;
        if (only && body.status === "closed") changes.status = "closed";
        else if (only && body.status === "open" && DONE.includes(row.status)) changes.status = "open";
        else if (only && body.rating !== undefined && DONE.includes(row.status)) {
          if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5) throw new Fail(400, "Rate from 1 to 5.");
          changes.rating = body.rating;
        } else throw new Fail(403, "Only staff can change that.");
      }
      const keys = Object.keys(changes).filter((k) => changes[k] !== row[k]);
      if (keys.length) {
        const sets = keys.map((k, i) => `${k} = $${i + 2}`);
        if (keys.includes("status")) {
          if (!DONE.includes(changes.status)) sets.push("resolved_at = null", "rating = null");
          else sets.push("resolved_at = coalesce(resolved_at, now())");
        }
        await db.query(`update requests set ${sets.join(", ")}, updated_at = now() where id = $1`, [id, ...keys.map((k) => changes[k])]);
        for (const k of keys)
          await log(db, id, user.id, "change", k === "assignee_id" ? (changes[k] ? "Took ownership" : "Released ownership") : k === "rating" ? `Rated the work ${changes[k]} out of 5` : `${k[0].toUpperCase() + k.slice(1)} set to ${changes[k]}`);
      }
      return { ok: true };
    }
    if (method === "POST") {
      await limit(db, `comment:${user.id}`, 60, 3600);
      const internal = isStaff(user) && body.internal === true;
      await log(db, id, user.id, internal ? "note" : "comment", text(body, "body", 1, 1000), internal);
      await db.query(`update requests set updated_at = now() where id = $1`, [id]);
      return { ok: true };
    }
  }
  const people = /^users(?:\/(\d{1,5}))?$/.exec(path);
  if (people && user.role === "admin") {
    if (method === "GET") {
      const total = (await db.query(`select count(*)::int as n from users`)).rows[0].n;
      const pages = Math.max(1, Math.ceil(total / PAGE)), page = Math.min(pages, Math.max(1, Number(people[1]) || 1));
      const { rows } = await db.query(`select id, email, name, role, created_at from users order by id limit ${PAGE} offset $1`, [(page - 1) * PAGE]);
      return { users: rows, total, page, pages };
    }
    if (method === "PATCH") {
      if (body.id === user.id) throw new Fail(400, "You cannot change your own role.");
      const { rows } = await db.query(`update users set role = $2 where id = $1 returning id`, [Number(body.id) || 0, pick(body.role, ROLES, "role")]);
      if (!rows[0]) throw new Fail(404, "User not found.");
      return { ok: true };
    }
  }
  throw new Fail(404, "Not found.");
}

async function readBody(req, max) {
  if (req.body !== undefined) {
    const parsed = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body;
    if (JSON.stringify(parsed ?? null).length > max) throw new Fail(413, "Request is too large.");
    return parsed;
  }
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > max) throw new Fail(413, "Request is too large.");
  }
  return JSON.parse(raw || "{}");
}

export async function handle(db, req, res, path) {
  const send = (status, data) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(data));
  };
  try {
    if (!db) throw new Fail(503, "Service requests are not connected to a database yet.");
    let body = {};
    if (req.method !== "GET") {
      // JSON only, from our own pages: blocks cross-site form posts
      if (!String(req.headers["content-type"] || "").startsWith("application/json")) throw new Fail(415, "Send JSON.");
      const origin = req.headers.origin;
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== (req.headers["x-forwarded-host"] || req.headers.host))) throw new Fail(403, "Cross-site request refused.");
      try {
        // only filing a report carries a photo, so only it gets the larger limit
        body = await readBody(req, path === "requests" ? PHOTO_MAX + 20000 : 20000);
      } catch (e) {
        throw e instanceof Fail ? e : new Fail(400, "Invalid JSON.");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Fail(400, "Invalid JSON.");
    }
    await migrate(db);
    send(200, await route(db, req, res, path, body));
  } catch (e) {
    if (e instanceof Fail) return send(e.status, { error: e.message });
    console.error("api error:", e.message);
    send(500, { error: "Something went wrong on the server." });
  }
}
