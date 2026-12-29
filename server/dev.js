// Local server: static files from web/ plus the API on an embedded Postgres (PGlite) or DATABASE_URL.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./app.js";

const root = fileURLToPath(new URL("../web/", import.meta.url));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml" };
let db;
if (process.env.DATABASE_URL) {
  const pg = (await import("pg")).default;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
} else {
  const { PGlite } = await import("@electric-sql/pglite");
  db = new PGlite(process.env.PGLITE_DIR); // in memory unless a folder is given
}
const port = process.env.PORT || 4750;
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/api/")) return handle(db, req, res, url.pathname.slice(5));
  const file = normalize(join(root, url.pathname.endsWith("/") ? url.pathname + "index.html" : url.pathname));
  if (!file.startsWith(normalize(root).replace(/[\\/]$/, "") + sep)) return res.writeHead(403).end();
  try {
    const data = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" }).end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
