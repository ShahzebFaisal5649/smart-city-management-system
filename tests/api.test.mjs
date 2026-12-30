// End-to-end API checks against an in-memory Postgres: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { handle } from "../server/app.js";
import { inCitySchema } from "../server/qualify.js";

const raw = new PGlite();
const db = inCitySchema(raw);
process.env.ADMIN_CODE = "admin-code-for-tests";

function client(ip) {
  let cookie = "";
  return async (method, path, body, headers = {}) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(d) { this.data = JSON.parse(d); } };
    const req = { method, body, socket: { remoteAddress: ip }, headers: { host: "city.test", cookie, "content-type": "application/json", ...headers } };
    await handle(db, req, res, path);
    if (res.headers["set-cookie"]) cookie = res.headers["set-cookie"].split(";")[0];
    return { status: res.statusCode, ...res.data };
  };
}
const password = "a-long-enough-password";
const resident = client("1"), other = client("2"), staff = client("3"), admin = client("4");

test("accounts and sessions", async () => {
  assert.equal((await resident("GET", "session")).user, null);
  assert.equal((await resident("GET", "requests")).status, 401);
  assert.equal((await resident("POST", "register", { name: "Resident One", email: "r@example.com", password: "short" })).status, 400);
  const made = await resident("POST", "register", { name: "Resident One", email: "R@example.com", password });
  assert.equal(made.user.role, "resident");
  assert.equal(made.user.password, undefined);
  assert.equal((await other("POST", "register", { name: "Copy", email: "r@example.com", password })).status, 409);
  assert.equal((await other("POST", "register", { name: "Resident Two", email: "o@example.com", password })).status, 200);
  assert.equal((await staff("POST", "register", { name: "Staff", email: "s@example.com", password, code: "wrong" })).status, 403);
  assert.equal((await admin("POST", "register", { name: "Admin", email: "a@example.com", password, code: process.env.ADMIN_CODE })).user.role, "admin");
  assert.equal((await client("5")("POST", "register", { name: "Second", email: "x@example.com", password, code: process.env.ADMIN_CODE })).status, 403, "the setup code works only until there is an administrator");
  assert.equal((await staff("POST", "register", { name: "Staff", email: "s@example.com", password, code: "staff-code-for-tests" })).status, 403, "no shared staff code");
  const invite = await admin("POST", "invites", { role: "staff" });
  assert.equal((await client("6")("POST", "register", { name: "Copy", email: "a@example.com", password, code: invite.code })).status, 409);
  assert.equal((await staff("POST", "register", { name: "Staff", email: "s@example.com", password, code: invite.code.toLowerCase() })).user.role, "staff");
  assert.equal((await client("7")("POST", "register", { name: "Again", email: "y@example.com", password, code: invite.code })).status, 403, "single use");
  assert.equal((await staff("POST", "invites", { role: "admin" })).status, 404);
  const stored = (await db.query("select password from users limit 1")).rows[0].password;
  assert.ok(!stored.includes(password));
});

test("requests respect ownership and roles", async () => {
  const body = { type: "Road damage", district: "Lahore", title: "Deep pothole on main road", description: "A deep pothole near the bus stop." };
  assert.equal((await resident("POST", "requests", { ...body, type: "Nonsense" })).status, 400);
  const { id } = await resident("POST", "requests", body);
  assert.equal((await resident("GET", "requests")).requests.length, 1);
  assert.equal((await other("GET", "requests")).requests.length, 0);
  assert.equal((await other("GET", `requests/${id}`)).status, 404);
  assert.equal((await other("POST", `requests/${id}`, { body: "hello" })).status, 404);
  assert.equal((await resident("PATCH", `requests/${id}`, { status: "resolved" })).status, 403);
  assert.equal((await staff("PATCH", `requests/${id}`, { status: "in progress", assign: true })).status, 200);
  await resident("POST", `requests/${id}`, { body: "Thank you" });
  const full = await resident("GET", `requests/${id}`);
  assert.equal(full.request.status, "in progress");
  assert.equal(full.request.assignee, "Staff");
  assert.equal(full.events.length, 4);
  assert.equal((await resident("GET", "users")).status, 404);
  assert.equal((await staff("GET", "users")).status, 404);
});

test("admin manages roles", async () => {
  const { users } = await admin("GET", "users");
  assert.equal(users.length, 4);
  const two = users.find((u) => u.email === "o@example.com");
  assert.equal((await admin("PATCH", "users", { id: two.id, role: "staff" })).status, 200);
  assert.equal((await other("GET", "requests")).requests.length, 1);
});

test("cross-site, content type and rate limits", async () => {
  assert.equal((await resident("POST", "logout", {}, { origin: "https://evil.example" })).status, 403);
  assert.equal((await resident("POST", "logout", {}, { "content-type": "text/plain" })).status, 415);
  assert.equal((await resident("POST", "logout", {})).status, 200);
  assert.equal((await resident("GET", "requests")).status, 401);
  const guess = client("9");
  let last;
  for (let i = 0; i < 10; i++) last = await guess("POST", "login", { email: "r@example.com", password: "wrong-password" });
  assert.equal(last.status, 429);
});

test("tables live in the city schema", async () => {
  const { rows } = await raw.query("select table_schema, count(*)::int as n from information_schema.tables where table_name in ('users','sessions','requests','events','rate_limits','photos','supports','invites') group by 1", []);
  assert.deepEqual(rows, [{ table_schema: "city", n: 8 }]);
});

const report = { type: "Water supply", district: "Multan", title: "No water since morning", description: "The whole lane has had no water since 6 am.", landmark: "Near the girls school" };
const tinyJpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
const citizen = client("20"), neighbour = client("21"), worker = client("22");

test("district, photo and origin are validated", async () => {
  for (const [c, email, code] of [[citizen, "c@example.com"], [neighbour, "n@example.com"], [worker, "w@example.com", (await admin("POST", "invites", { role: "staff" })).code]])
    assert.equal((await c("POST", "register", { name: email[0] + " person", email, password, code })).status, 200);
  assert.equal((await citizen("POST", "requests", { ...report, district: "Atlantis" })).status, 400);
  assert.equal((await citizen("POST", "requests", { ...report, photo: "data:image/png;base64,AAAA" })).status, 400);
  assert.equal((await citizen("POST", "requests", { ...report, photo: "data:image/jpeg;base64,/9j/" + "A".repeat(290000) })).status, 400);
  assert.equal((await citizen("POST", "logout", {}, { origin: "null" })).status, 403);
  assert.equal((await citizen("POST", "login", { email: "c@example.com", password: "x".repeat(30000) })).status, 413);
});

test("sharing, supporting and private staff notes", async () => {
  const hidden = (await citizen("POST", "requests", { ...report, title: "Private report here" })).id;
  const { id } = await citizen("POST", "requests", { ...report, shared: true, photo: tinyJpeg });
  const list = (await neighbour("GET", "community")).requests;
  assert.ok(list.some((r) => r.id === id) && !list.some((r) => r.id === hidden));
  const shown = list.find((r) => r.id === id);
  for (const key of ["author", "author_id", "description", "rating"]) assert.equal(shown[key], undefined);
  assert.equal((await neighbour("GET", `requests/${id}`)).status, 404);
  assert.equal((await neighbour("POST", `community/${hidden}`, { support: true })).status, 404);
  assert.equal((await citizen("POST", `community/${id}`, { support: true })).status, 400);
  await neighbour("POST", `community/${id}`, { support: true });
  await neighbour("POST", `community/${id}`, { support: true });
  assert.equal((await citizen("GET", `requests/${id}`)).request.supporters, 1);
  await worker("POST", `requests/${id}`, { body: "Pump fuse needs replacing", internal: true });
  await citizen("POST", `requests/${id}`, { body: "Still dry", internal: true });
  const seen = await citizen("GET", `requests/${id}`), full = await worker("GET", `requests/${id}`);
  assert.ok(!seen.events.some((e) => e.body.includes("fuse")));
  assert.ok(full.events.some((e) => e.internal && e.body.includes("fuse")));
  assert.ok(seen.events.some((e) => e.body === "Still dry" && !e.internal));
  assert.equal(seen.photo, tinyJpeg);
});

test("targets, rating, reopening and the public counts", async () => {
  const { id } = await citizen("POST", "requests", { ...report, priority: "high" });
  let r = (await citizen("GET", `requests/${id}`)).request;
  assert.equal((new Date(r.due_at) - new Date(r.created_at)) / 3600000, 48);
  assert.equal((await citizen("PATCH", `requests/${id}`, { rating: 4 })).status, 403);
  await worker("PATCH", `requests/${id}`, { status: "resolved" });
  assert.equal((await citizen("PATCH", `requests/${id}`, { rating: 9 })).status, 400);
  assert.equal((await citizen("PATCH", `requests/${id}`, { rating: 4 })).status, 200);
  assert.equal((await neighbour("PATCH", `requests/${id}`, { status: "open" })).status, 404);
  assert.equal((await citizen("PATCH", `requests/${id}`, { status: "open" })).status, 200);
  r = (await citizen("GET", `requests/${id}`)).request;
  assert.deepEqual([r.status, r.rating, r.resolved_at], ["open", null, null]);
  const counts = (await client("23")("GET", "city")).districts;
  assert.ok(counts.find((d) => d.district === "Multan").open >= 2);
  assert.deepEqual(Object.keys(counts[0]).sort(), ["district", "open"]);
});

test("changing the password ends other sessions", async () => {
  const second = client("24");
  await second("POST", "login", { email: "c@example.com", password });
  assert.equal((await citizen("POST", "password", { current: "wrong-password", next: "another-long-password" })).status, 403);
  assert.equal((await citizen("POST", "password", { current: password, next: "another-long-password" })).status, 200);
  assert.equal((await second("GET", "requests")).status, 401);
  assert.equal((await citizen("GET", "requests")).status, 200);
});

test("a recovery code resets the password once", async () => {
  const person = client("30"), elsewhere = client("31");
  await person("POST", "register", { name: "Forgetful", email: "f@example.com", password });
  assert.equal((await person("POST", "recovery-code", { current: "wrong-password" })).status, 403);
  const { code } = await person("POST", "recovery-code", { current: password });
  const next = "a-brand-new-password";
  assert.equal((await elsewhere("POST", "recover", { email: "f@example.com", code: "AAAA-AAAA-AAAA-AAAA", next })).status, 401);
  assert.equal((await elsewhere("POST", "recover", { email: "f@example.com", code: code.toLowerCase(), next })).status, 200);
  assert.equal((await person("GET", "requests")).status, 401);
  assert.equal((await elsewhere("POST", "recover", { email: "f@example.com", code, next })).status, 401);
  assert.equal((await client("32")("POST", "login", { email: "f@example.com", password: next })).status, 200);
});

test("the people list is paged and only for administrators", async () => {
  for (let i = 0; i < 20; i++) await db.query("insert into users (email, name, password) values ($1, 'P', 'x:y')", [`p${i}@example.com`]);
  const one = await admin("GET", "users"), two = await admin("GET", "users/2");
  assert.equal(one.users.length, 20);
  assert.equal(one.pages, 2);
  assert.equal(two.users.length, one.total - 20);
  assert.ok(one.users.every((u) => !("password" in u) && !("recovery_hash" in u)));
  assert.equal((await client("33")("GET", "users/2")).status, 401);
});
