import { readFileSync } from "node:fs";
import { postgres } from "../server/database.mjs";
const db = postgres(
  process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
);
try {
  const sql = readFileSync(
    new URL("../migrations/001_initial.sql", import.meta.url),
    "utf8",
  );
  const client = await db.pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('mintshade-schema',0))",
    );
    await client.query(sql);
    await client.query("COMMIT");
    console.log("Mintshade PostgreSQL schema ready.");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
} catch (e) {
  console.error("Schema setup failed.", e.code || "Check database access.");
  process.exitCode = 1;
} finally {
  await db.close();
}
