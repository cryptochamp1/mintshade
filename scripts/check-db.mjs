// Check the runtime connection without reading customer rows or changing data.
import { postgres } from "../server/database.mjs";
const tables = [
  "access",
  "activity",
  "mirror",
  "fulfillment",
  "orders",
  "private_orders",
  "private_quotes",
  "review",
  "shops",
];
let db;
try {
  db = postgres(process.env.DATABASE_URL);
  await db.transaction("schema-check", async (client) => {
    for (const table of tables) {
      const row = await client
        .prepare(
          `SELECT has_table_privilege(current_user, ?, 'SELECT') AND has_table_privilege(current_user, ?, 'INSERT') AND has_table_privilege(current_user, ?, 'UPDATE') AS allowed`,
        )
        .get(...Array(3).fill("mintshade." + table));
      if (!row.allowed) throw Error("Table permissions missing");
    }
    for (const table of ["orders", "activity"]) {
      const row = await client
        .prepare(
          "SELECT has_sequence_privilege(current_user, ?, 'USAGE') AS allowed",
        )
        .get("mintshade." + table + "_rowid_seq");
      if (!row.allowed) throw Error("Sequence permissions missing");
    }
  });
  console.log(
    "Mintshade runtime connection, transaction lock and schema permissions verified.",
  );
} catch (e) {
  console.error(
    "Database check failed. Check DATABASE_URL, schema and role permissions.",
    e.code || "",
  );
  process.exitCode = 1;
} finally {
  await db?.close();
}
