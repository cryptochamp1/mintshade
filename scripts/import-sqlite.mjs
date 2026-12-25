// Explicit one-way migration. The source is always opened read-only.
import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { postgres } from "../server/database.mjs";

const sources = {
  private: {
    private_orders:
      "id ownerHash buyerHash digest expiresAt updatedAt status attemptHash payload",
    private_quotes: "id rootDigest quote requested canceled",
  },
  business: {
    access: "id scope credential role created revoked",
    mirror: "scope version updated events",
    review: "id scope actor request title cents created status",
    activity: "scope actor event target stamp",
  },
  store: { shops: "id data", orders: "id shop offer body asset" },
};
export async function importLocal(
  pool,
  dir,
  { demo = false, apply = false } = {},
) {
  const client = await pool.connect();
  const counts = {};
  try {
    await client.query("BEGIN");
    await client.query(
      "SET LOCAL search_path TO pg_catalog, mintshade; SET LOCAL lock_timeout='5s'",
    );
    const tables = Object.values(sources).flatMap(Object.keys);
    await client.query(
      "LOCK TABLE " + tables.join(",") + " IN ACCESS EXCLUSIVE MODE",
    );
    for (const name of tables) {
      if ((await client.query("SELECT 1 FROM " + name + " LIMIT 1")).rowCount)
        throw Error("Destination must be empty.");
    }
    for (const [key, group] of Object.entries(sources)) {
      if (key === "store" && !demo) continue;
      const file = resolve(dir, key + ".db");
      if (!existsSync(file)) continue;
      const reader = new DatabaseSync(file, { readOnly: true });
      try {
        reader.exec("BEGIN");
        for (const [name, spec] of Object.entries(group)) {
          if (
            name === "private_quotes" &&
            !reader
              .prepare(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
              )
              .get(name)
          )
            continue;
          const columns = spec.split(" ");
          const insert =
            "INSERT INTO " +
            name +
            "(" +
            columns.join(",") +
            ") VALUES (" +
            columns.map((_, i) => "$" + (i + 1)).join(",") +
            ")";
          const select = reader.prepare(
            "SELECT " + columns.join(",") + " FROM " + name + " ORDER BY rowid",
          );
          select.setReturnArrays(true);
          counts[name] = 0;
          for (const row of select.iterate()) {
            await client.query(insert, row);
            counts[name]++;
          }
        }
      } finally {
        reader.close();
      }
    }
    if (!Object.keys(counts).length)
      throw Error("No source databases selected.");
    await client.query(apply ? "COMMIT" : "ROLLBACK");
    return counts;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [dir, ...options] = process.argv.slice(2);
  if (
    !dir ||
    dir.startsWith("-") ||
    options.some((v) => !["--apply", "--include-demo"].includes(v))
  )
    throw Error(
      "Usage: npm run db:import -- DIRECTORY [--apply] [--include-demo]",
    );
  const db = postgres(
    process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL,
  );
  const apply = options.includes("--apply");
  try {
    const totals = await importLocal(db.pool, dir, {
      demo: options.includes("--include-demo"),
      apply,
    });
    console.log(apply ? "Imported rows" : "Dry run rolled back", totals);
  } catch (e) {
    console.error(
      "Import failed. Check for a valid backup and empty, migrated destination.",
      e.code || "",
    );
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
