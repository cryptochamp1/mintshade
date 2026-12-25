import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { importLocal } from "../scripts/import-sqlite.mjs";
import { privateOrders } from "../server/private.mjs";
import { teamApi } from "../server/business.mjs";
import { shop } from "../server/shop.mjs";
import { postgres } from "../server/database.mjs";
import { usePg } from "./pg-harness.mjs";
assert(usePg);
const db = postgres(process.env.TEST_DATABASE_URL);
const dir = mkdtempSync(join(tmpdir(), "import-fixture-"));
try {
  for (const fn of [privateOrders, teamApi, shop]) fn(dir).close();
  const local = new DatabaseSync(join(dir, "private.db"));
  local
    .prepare("INSERT INTO private_orders VALUES(?,?,?,?,?,?,?,?,?)")
    .run(
      "1".repeat(32),
      "a".repeat(64),
      "b".repeat(64),
      "f".repeat(64),
      Date.now(),
      Date.now(),
      "Delivered",
      null,
      "sealed-test-value",
    );
  local.close();
  const options = { demo: true };
  const counts = await importLocal(db.pool, dir, options);
  assert.equal(counts.private_orders, 1);
  assert.equal(Object.keys(counts).length, 8);
  const rows = () =>
    db.pool.query("SELECT payload FROM mintshade.private_orders");
  assert(!(await rows()).rowCount);
  await importLocal(db.pool, dir, { ...options, apply: true });
  assert.equal((await rows()).rows[0].payload, "sealed-test-value");
  await assert.rejects(
    () => importLocal(db.pool, dir, { apply: true }),
    /empty/,
  );
  console.log("PASS SQLite backup dry run, import and overwrite guard");
} finally {
  await db.close();
  rmSync(dir, { recursive: true });
}
