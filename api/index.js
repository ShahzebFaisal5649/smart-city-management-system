import pg from "pg";
import { inCitySchema } from "../server/qualify.js";
import { handle } from "../server/app.js";

const url = process.env.DATABASE_URL;
const db = url ? inCitySchema(new pg.Pool({ connectionString: url, max: 3 })) : null;

export default (req, res) => {
  const path = new URL(req.url, "http://x");
  const route = path.searchParams.get("path") ?? path.pathname.replace(/^\/api\/?/, "");
  return handle(db, req, res, route.replace(/\/+$/, ""));
};
