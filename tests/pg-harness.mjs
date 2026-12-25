import { postgres } from "../server/database.mjs";
import { readFileSync } from "node:fs";
import { GET, POST } from "../api/router.js";
export const usePg = process.env.MINTSHADE_TEST_PG === "1";
if (usePg) {
  const u = new URL(process.env.TEST_DATABASE_URL);
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(u.hostname) ||
    !/^\/mintshade_test_[a-f0-9]{16}$/.test(u.pathname)
  )
    throw Error("Isolated test database required.");
  process.env.DATABASE_URL = u.href;
}
export function target(t, dir) {
  if (!usePg) return dir;
  const db = postgres(process.env.TEST_DATABASE_URL);
  t.after(() => db.close());
  return db;
}
export async function persisted(file, table) {
  if (!usePg) return readFileSync(file);
  const db = postgres(process.env.TEST_DATABASE_URL);
  try {
    const data = await db.pool.query(
      table === "access"
        ? "select * from mintshade.access"
        : "select * from mintshade.private_orders",
    );
    return Buffer.from(JSON.stringify(data.rows));
  } finally {
    await db.close();
  }
}
// Exercise the actual Web handlers with a local Node HTTP transport.
export async function web(req, res) {
  const url = new URL(req.url, "http://" + req.headers.host);
  const path = url.pathname.slice(5);
  url.pathname = "/api/router";
  url.searchParams.set("msroute", path);
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    ...(req.method === "POST" ? { body: req, duplex: "half" } : {}),
  });
  const response = await (req.method === "POST" ? POST : GET)(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}
