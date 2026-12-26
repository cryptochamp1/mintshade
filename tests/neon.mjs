// One transaction with session-private copies of the schema. No customer rows.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { postgres } from "../server/database.mjs";
import { privateOrders } from "../server/private.mjs";
const fresh = (length = 32) => randomBytes(length).toString("hex");
const id = fresh(16),
  buyer = fresh(),
  owner = fresh(),
  attempt = fresh(16);
const payload = randomBytes(64).toString("base64");
let db,
  step = "connect";
try {
  db = postgres(process.env.DATABASE_URL, { serverless: true });
  await db.transaction("invoice:" + id, async (client) => {
    step = "temporary schema";
    for (const name of ["private_orders", "private_quotes", "fulfillment"]) {
      await client
        .prepare(
          "CREATE TEMP TABLE " +
            name +
            " (LIKE mintshade." +
            name +
            " INCLUDING ALL) ON COMMIT DROP",
        )
        .run();
    }
    await client.prepare("SET LOCAL search_path TO pg_catalog, pg_temp").run();
    const service = privateOrders({ transaction: (_, fn) => fn(client) });
    const server = createServer(service);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      async function call(token, action, fields, expected) {
        step = action;
        const response = await fetch(
          "http://127.0.0.1:" + server.address().port + "/" + id,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: "Bearer " + token,
            },
            body: JSON.stringify({ action, ...fields }),
          },
        );
        const data = await response.json();
        if (typeof expected === "number")
          assert.equal(response.status, expected);
        else {
          assert.equal(response.status, 200);
          assert.equal(data.status, expected);
        }
        return data;
      }
      await call(
        owner,
        "create",
        {
          buyerHash: createHash("sha256").update(buyer).digest("hex"),
          digest: fresh(),
          expiresAt: Date.now() + 120000,
        },
        "Open",
      );
      await call(buyer, "reserve", { attempt }, "Reserved");
      await call(buyer, "reserve", { attempt: fresh(16) }, 409);
      await call(buyer, "submit", { attempt }, "Submitted");
      await call(buyer, "verify", {}, 403);
      await call(owner, "verify", {}, "Verified");
      await call(owner, "deliver", { payload }, "Delivered");
      assert.equal(
        (await call(buyer, "read", {}, "Delivered")).payload,
        payload,
      );
    } finally {
      server.close();
    }
  });
  console.log(
    "PASS temporary PostgreSQL invoice, conflict, buyer restrictions, merchant verification and delivery",
  );
} catch (e) {
  console.error("Invoice test failed at", step, e.code || "");
  process.exitCode = 1;
} finally {
  await db?.close();
}
