// Service-request API. `db` is anything with query(text, params) returning { rows }.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { SCHEMA } from "./schema.js";

const scrypt = promisify(scryptCb);
export const TYPES = ["Road damage", "Street light", "Water supply", "Sewerage", "Garbage collection", "Traffic signal", "Other"];
export const PRIORITIES = ["low", "normal", "high"];
export const STATUSES = ["open", "in progress", "resolved", "closed"];
const ROLES = ["resident", "staff", "admin"];
const WEEK = 7 * 24 * 3600;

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
  r.author_id, a.name as author, r.assignee_id, s.name as assignee
  from requests r join users a on a.id = r.author_id left join users s on s.id = r.assignee_id`;
const isStaff = (u) => u.role === "staff" || u.role === "admin";
const log = (db, requestId, userId, kind, body) => db.query(`insert into events (request_id, user_id, kind, body) values ($1, $2, $3, $4)`, [requestId, userId, kind, body]);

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
    let role = "resident";
    if (body.code) {
      if (process.env.ADMIN_CODE && sameText(String(body.code), process.env.ADMIN_CODE)) role = "admin";
      else if (process.env.STAFF_CODE && sameText(String(body.code), process.env.STAFF_CODE)) role = "staff";
      else throw new Fail(403, "That staff code is not valid.");
    }
    const { rows } = await db.query(`insert into users (email, name, password, role) values ($1, $2, $3, $4) on conflict (email) do nothing returning id, email, name, role`, [email, name, await hashPassword(password), role]);
    if (!rows[0]) throw new Fail(409, "An account with that email already exists.");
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
    await startSession(db, req, res, user);
    return { user };
  }
  if (path === "logout" && method === "POST") {
    const token = tokenOf(req);
    if (token) await db.query(`delete from sessions where token_hash = $1`, [sha(token)]);
    res.setHeader("Set-Cookie", cookie(req, "", 0));
    return { ok: true };
  }

  const user = await currentUser(db, req);
  if (!user) throw new Fail(401, "Sign in to continue.");

  if (path === "requests" && method === "GET") {
    const { rows } = await db.query(`${REQUEST} ${isStaff(user) ? "" : "where r.author_id = $1"} order by r.created_at desc limit 500`, isStaff(user) ? [] : [user.id]);
    return { requests: rows };
  }
  if (path === "requests" && method === "POST") {
    await limit(db, `create:${user.id}`, 20, 3600);
    const values = [user.id, pick(body.type, TYPES, "request type"), text(body, "district", 2, 60), text(body, "title", 5, 120), text(body, "description", 10, 2000), pick(body.priority || "normal", PRIORITIES, "priority")];
    const { rows } = await db.query(`insert into requests (author_id, type, district, title, description, priority) values ($1, $2, $3, $4, $5, $6) returning id`, values);
    await log(db, rows[0].id, user.id, "created", "Request filed");
    return { id: rows[0].id };
  }
  const one = /^requests\/(\d{1,9})$/.exec(path);
  if (one) {
    const id = +one[1], row = await findRequest(db, id, user);
    if (method === "GET") {
      const { rows } = await db.query(`select e.id, e.kind, e.body, e.created_at, u.name as who, u.role from events e left join users u on u.id = e.user_id where e.request_id = $1 order by e.id`, [id]);
      return { request: row, events: rows };
    }
    if (method === "PATCH") {
      const changes = {};
      if (isStaff(user)) {
        if (body.status !== undefined) changes.status = pick(body.status, STATUSES, "status");
        if (body.priority !== undefined) changes.priority = pick(body.priority, PRIORITIES, "priority");
        if (body.assign !== undefined) changes.assignee_id = body.assign ? user.id : null;
      } else {
        if (body.status !== "closed" || Object.keys(body).length !== 1) throw new Fail(403, "Only staff can change that.");
        changes.status = "closed";
      }
      const keys = Object.keys(changes).filter((k) => changes[k] !== row[k]);
      if (keys.length) {
        await db.query(`update requests set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")}, updated_at = now() where id = $1`, [id, ...keys.map((k) => changes[k])]);
        for (const k of keys) await log(db, id, user.id, "change", k === "assignee_id" ? (changes[k] ? "Took ownership" : "Released ownership") : `${k[0].toUpperCase() + k.slice(1)} set to ${changes[k]}`);
      }
      return { ok: true };
    }
    if (method === "POST") {
      await limit(db, `comment:${user.id}`, 60, 3600);
      await log(db, id, user.id, "comment", text(body, "body", 1, 1000));
      await db.query(`update requests set updated_at = now() where id = $1`, [id]);
      return { ok: true };
    }
  }
  if (path === "users" && user.role === "admin") {
    if (method === "GET") return { users: (await db.query(`select id, email, name, role, created_at from users order by id limit 500`)).rows };
    if (method === "PATCH") {
      if (body.id === user.id) throw new Fail(400, "You cannot change your own role.");
      const { rows } = await db.query(`update users set role = $2 where id = $1 returning id`, [Number(body.id) || 0, pick(body.role, ROLES, "role")]);
      if (!rows[0]) throw new Fail(404, "User not found.");
      return { ok: true };
    }
  }
  throw new Fail(404, "Not found.");
}

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body;
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 20000) throw new Fail(413, "Request is too large.");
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
      if (origin && new URL(origin).host !== (req.headers["x-forwarded-host"] || req.headers.host)) throw new Fail(403, "Cross-site request refused.");
      try {
        body = await readBody(req);
      } catch (e) {
        throw e instanceof Fail ? e : new Fail(400, "Invalid JSON.");
      }
      if (!body || typeof body !== "object") throw new Fail(400, "Invalid JSON.");
    }
    await migrate(db);
    send(200, await route(db, req, res, path, body));
  } catch (e) {
    if (e instanceof Fail) return send(e.status, { error: e.message });
    console.error("api error:", e.message);
    send(500, { error: "Something went wrong on the server." });
  }
}
