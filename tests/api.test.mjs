// End-to-end API checks against an in-memory Postgres: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { handle } from "../server/app.js";
import { inCitySchema } from "../server/qualify.js";

const raw = new PGlite();
const db = inCitySchema(raw);
process.env.STAFF_CODE = "staff-code-for-tests";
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
  assert.equal((await staff("POST", "register", { name: "Staff", email: "s@example.com", password, code: process.env.STAFF_CODE })).user.role, "staff");
  assert.equal((await admin("POST", "register", { name: "Admin", email: "a@example.com", password, code: process.env.ADMIN_CODE })).user.role, "admin");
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
  const { rows } = await raw.query("select table_schema, count(*)::int as n from information_schema.tables where table_name in ('users','sessions','requests','events','rate_limits') group by 1", []);
  assert.deepEqual(rows, [{ table_schema: "city", n: 5 }]);
});
