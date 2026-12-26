import { target, persisted } from "./pg-harness.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateOrders } from "../server/private.mjs";

const fresh = (n = 32) => randomBytes(n).toString("hex");
const hash = (value) => createHash("sha256").update(value).digest("hex");

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "mintshade-order-"));
  const db = join(dir, "private.db");
  const owner = fresh(),
    buyer = fresh(),
    id = fresh(16);
  const defaults = {
    action: "create",
    buyerHash: hash(buyer),
    digest: fresh(),
    expiresAt: Date.now() + 60000,
  };
  const servers = new Set();
  t.after(async () => {
    for (const stop of servers) await stop();
    rmSync(dir, { recursive: true, force: true });
  });
  async function connect() {
    const service = privateOrders(target(t, dir));
    const server = createServer(service);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const close = async () => {
      await new Promise((resolve) => server.close(resolve));
      servers.delete(close);
      service.close();
    };
    servers.add(close);
    const url = "http://127.0.0.1:" + server.address().port;
    const call = async (token, body, path = id) => {
      const response = await fetch(url + "/" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + token,
        },
        body: JSON.stringify(
          typeof body === "string" ? { action: body } : body,
        ),
      });
      assert.equal(response.headers.get("cache-control"), "no-store");
      return { code: response.status, data: await response.json() };
    };
    return { call, close, url };
  }
  return { db, owner, buyer, id, defaults, connect, ...(await connect()) };
}

test("private invoices use distinct credentials, immutable terms and minimal records", async (t) => {
  const { call, defaults, db, owner, buyer, id, url } = await fixture(t);
  assert.equal((await fetch(url + "/" + id)).status, 405);
  assert.equal((await call(owner, defaults, "abc")).code, 404);
  assert.equal((await call("bad token", defaults)).code, 403);
  assert.equal((await call(owner, "read")).code, 403);
  for (const extra of [
    { buyerHash: hash(owner) },
    { buyerHash: fresh(16) },
    { digest: [] },
    { expiresAt: Date.now() - 1000 },
    { expiresAt: "1" },
  ]) {
    assert.equal((await call(owner, { ...defaults, ...extra })).code, 400);
  }
  const sample = "ignored plaintext title";
  const result = await call(owner, { ...defaults, title: sample });
  assert.equal(result.code, 200);
  assert.deepEqual(result.data, {
    status: "Open",
    digest: defaults.digest,
    expiresAt: defaults.expiresAt,
    updatedAt: result.data.updatedAt,
  });
  assert.ok(Number.isSafeInteger(result.data.updatedAt));
  assert.deepEqual(await call(owner, defaults), result);
  assert.deepEqual(await call(buyer, "read"), result);
  assert.equal((await call(fresh(), "read")).code, 403);
  assert.equal((await call(fresh(), defaults)).code, 403);
  assert.equal((await call(buyer, defaults)).code, 403);
  assert.equal((await call(owner, { ...defaults, digest: fresh() })).code, 409);
  assert.equal(
    (await call(owner, { ...defaults, buyerHash: fresh() })).code,
    409,
  );
  assert.equal((await call(owner, "deliver")).code, 409);
  assert.equal(
    (await call(owner, { action: "reserve", attempt: fresh(16) })).code,
    403,
  );
  for (const action of ["deliver", "verify", "cancel"])
    assert.equal((await call(buyer, action)).code, 403);
  assert.deepEqual(await call(owner, "read"), result);
  const raw = await persisted(db, "private_orders");
  for (const secret of [owner, buyer, sample])
    assert.equal(raw.includes(secret), false);
  for (const secret of [owner, buyer]) assert.ok(raw.includes(hash(secret)));
});

test("one attempt wins across servers, persists after restart and cannot confirm payment", async (t) => {
  const { call, close, defaults, db, owner, buyer, connect } = await fixture(t);
  await call(owner, defaults);
  assert.equal((await call(buyer, "reserve")).code, 400);
  assert.equal(
    (await call(buyer, { action: "submit", attempt: fresh(16) })).code,
    409,
  );
  const other = await connect();
  const attempts = [fresh(16), fresh(16)];
  const results = await Promise.all(
    [call, other.call].map((send, i) =>
      send(buyer, { action: "reserve", attempt: attempts[i] }),
    ),
  );
  assert.deepEqual(results.map((r) => r.code).sort(), [200, 409]);
  const winner = results.findIndex((r) => r.code === 200);
  const attempt = attempts[winner];
  assert.equal(results[winner].data.status, "Reserved");
  assert.equal((await call(owner, "cancel")).code, 409);
  assert.equal(
    (await call(buyer, { action: "submit", attempt: attempts[1 - winner] }))
      .code,
    409,
  );
  await close();
  await other.close();
  const { call: restored } = await connect();
  assert.deepEqual(
    await restored(buyer, { action: "reserve", attempt }),
    results[winner],
  );
  assert.equal(
    (await persisted(db, "private_orders")).includes(attempt),
    false,
  );
  const submitted = await restored(buyer, { action: "submit", attempt });
  assert.equal(submitted.data.status, "Submitted");
  assert.deepEqual(
    await restored(buyer, { action: "submit", attempt }),
    submitted,
  );
  assert.deepEqual(await restored(owner, "read"), submitted);
  assert.equal((await restored(buyer, "verify")).code, 403);
  assert.equal((await restored(owner, "deliver")).code, 409);
  assert.equal((await restored(owner, "verify")).data.status, "Verified");
  const delivered = await restored(owner, "deliver");
  assert.equal(delivered.data.status, "Delivered");
  assert.equal("payload" in delivered.data, false);
  assert.deepEqual(await restored(owner, "verify"), delivered);
  assert.deepEqual(
    await restored(buyer, { action: "submit", attempt }),
    delivered,
  );
  assert.deepEqual(await restored(buyer, "read"), delivered);
});

test("expiry blocks new reservations, preserves pending attempts and allows late verification", async (t) => {
  const { call, owner, buyer, defaults } = await fixture(t);
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });
  const open = fresh(16),
    reserved = fresh(16),
    cancelled = fresh(16);
  const reserve = { action: "reserve", attempt: fresh(16) };
  for (const key of [open, reserved, cancelled])
    assert.equal((await call(owner, defaults, key)).data.status, "Open");
  assert.equal((await call(owner, "cancel", cancelled)).data.status, "Expired");
  assert.equal((await call(buyer, reserve, cancelled)).code, 409);
  assert.equal((await call(buyer, reserve, reserved)).data.status, "Reserved");
  t.mock.timers.tick(120000);
  assert.equal((await call(buyer, reserve, open)).code, 409);
  assert.equal((await call(owner, "read", open)).data.status, "Expired");
  assert.equal((await call(buyer, "read", reserved)).data.status, "Reserved");
  assert.equal((await call(owner, defaults, open)).data.status, "Expired");
  assert.equal((await call(owner, defaults, cancelled)).data.status, "Expired");
  assert.equal((await call(owner, defaults, reserved)).data.status, "Reserved");
  assert.equal((await call(owner, defaults, fresh(16))).code, 400);
  assert.equal(
    (await call(buyer, { ...reserve, action: "submit" }, reserved)).data.status,
    "Submitted",
  );
  for (const key of [open, cancelled])
    assert.equal((await call(owner, "verify", key)).code, 409);
  assert.equal((await call(owner, "verify", reserved)).data.status, "Verified");
});

test("delivery is owner-only, bounded, retrievable and immutable", async (t) => {
  const { call, owner, buyer, defaults } = await fixture(t);
  await call(owner, defaults);
  assert.equal((await call(owner, "verify")).data.status, "Verified");
  const delivery = (payload) => ({ action: "deliver", payload });
  for (const bad of ["hello", null, [], "a".repeat(40) + "!!"])
    assert.equal((await call(owner, delivery(bad))).code, 400);
  const max = 3 * 1024 * 1024;
  const oversized = Buffer.alloc(max + 1).toString("base64");
  assert.equal((await call(owner, delivery(oversized))).code, 413);
  const body = delivery(randomBytes(max).toString("base64"));
  assert.equal((await call(buyer, body)).code, 403);
  const result = await call(owner, body);
  assert.equal(result.data.status, "Delivered");
  assert.equal(result.data.payload, body.payload);
  assert.deepEqual(await call(owner, body), result);
  assert.equal((await call(owner, "deliver")).code, 409);
  assert.equal(
    (await call(owner, delivery(randomBytes(32).toString("base64")))).code,
    409,
  );
  assert.deepEqual(await call(buyer, "read"), result);
  assert.deepEqual(await call(owner, defaults), result);
  assert.equal((await call(fresh(), "read")).code, 403);
});

test("renewal preserves the original invoice, blocks stale tabs and late replacement", async (t) => {
  const { call, defaults, owner, buyer } = await fixture(t);
  const now = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now });
  const renew = {
    action: "renew",
    buyerHash: defaults.buyerHash,
    rootDigest: defaults.digest,
    ifDigest: defaults.digest,
    digest: fresh(),
    expiresAt: now + 240000,
    quote: randomBytes(128).toString("base64"),
  };
  await call(owner, defaults);
  assert.equal((await call(buyer, "refresh")).code, 409);
  assert.equal((await call(owner, renew)).code, 409);
  t.mock.timers.tick(65000);
  assert.equal((await call(buyer, "refresh")).data.requested, true);
  assert.equal((await call(buyer, renew)).code, 403);
  assert.equal((await call(owner, { ...renew, buyerHash: fresh() })).code, 409);
  const open = await call(owner, renew);
  assert.equal(open.data.status, "Open");
  assert.equal(open.data.quote, renew.quote);
  assert.equal(open.data.rootDigest, defaults.digest);
  assert.equal(open.data.requested, undefined);
  assert.deepEqual(await call(owner, renew), open);
  const reserve = { action: "reserve", attempt: fresh(16) };
  assert.equal((await call(buyer, reserve)).code, 409);
  assert.equal(
    (await call(buyer, { ...reserve, ifDigest: defaults.digest })).code,
    409,
  );
  assert.equal(
    (await call(buyer, { ...reserve, ifDigest: renew.digest })).data.status,
    "Reserved",
  );
  t.mock.timers.tick(300000);
  assert.equal(
    (
      await call(owner, {
        ...renew,
        ifDigest: renew.digest,
        digest: fresh(),
        expiresAt: now + 500000,
      })
    ).code,
    409,
  );
  assert.equal(
    (await call(owner, { action: "verify", ifDigest: defaults.digest })).code,
    409,
  );
  assert.equal(
    (await call(owner, { action: "verify", ifDigest: renew.digest })).data
      .status,
    "Verified",
  );
});

test("an opaque USDT reference survives immutable file delivery and submission retries", async (t) => {
  const { owner, buyer, call, defaults } = await fixture(t);
  const attempt = fresh(16);
  await call(owner, defaults);
  await call(buyer, { action: "reserve", attempt });
  const submit = { action: "submit", attempt };
  for (const payment of ["bad", "a".repeat(516), {}])
    assert.equal((await call(buyer, { ...submit, payment })).code, 400);
  const payment = randomBytes(94).toString("base64");
  const payload = randomBytes(83).toString("base64");
  const submitted = await call(buyer, { ...submit, payment });
  assert.equal(submitted.data.status, "Submitted");
  assert.equal(submitted.data.payload, undefined);
  assert.equal(submitted.data.payment, payment);
  assert.deepEqual(
    await call(buyer, { ...submit, payment: payload }),
    submitted,
  );
  assert.equal((await call(owner, { action: "deliver", payload })).code, 409);
  await call(owner, "verify");
  await call(owner, { action: "deliver", payload });
  const delivered = await call(buyer, "read");
  assert.equal(delivered.data.payment, payment);
  assert.equal(delivered.data.payload, payload);
  assert.equal(delivered.data.status, "Delivered");
  assert.equal(
    (await call(owner, { action: "deliver", payload: payment })).code,
    409,
  );
});

test("inventory cannot be double allocated, and cancellation releases an unused slot", async (t) => {
  const { owner, buyer, call, defaults, id } = await fixture(t);
  const terms = { mode: "details", slot: fresh() };
  const second = fresh(16);
  assert.equal((await call(owner, { ...defaults, terms })).code, 200);
  assert.equal((await call(owner, { ...defaults, terms }, second)).code, 409);
  assert.equal(
    (await call(buyer, { action: "reserve", attempt: fresh(16) })).code,
    400,
  );
  assert.equal((await call(owner, "cancel", id)).code, 200);
  assert.equal((await call(owner, { ...defaults, terms }, second)).code, 200);
  const details = randomBytes(130).toString("base64");
  assert.equal(
    (
      await call(
        buyer,
        { action: "reserve", attempt: fresh(16), details },
        second,
      )
    ).code,
    200,
  );
  assert.equal((await call(owner, "read", second)).data.details, details);
  assert.equal((await call(buyer, "read", second)).data.details, undefined);
  assert.equal((await call(owner, "cancel", second)).code, 409);
});

test("encrypted uploads are bounded, owner-only, immutable and gated on delivery", async (t) => {
  const { owner, buyer, call, defaults, id } = await fixture(t);
  const asset = { id, proof: fresh(), size: 104857601 };
  const terms = { mode: "standard", asset };
  assert.equal((await call(owner, { ...defaults, terms })).code, 400);
  asset.size = 100;
  assert.equal((await call(owner, { ...defaults, terms })).data.pending, true);
  const upload = {
    action: "upload",
    index: 0,
    data: randomBytes(128).toString("base64"),
  };
  const download = { action: "download", index: 0 };
  assert.equal((await call(buyer, upload)).code, 403);
  assert.equal((await call(owner, { ...upload, index: 1 })).code, 400);
  assert.equal((await call(owner, { ...upload, data: "QQ==" })).code, 400);
  assert.equal(
    (await call(buyer, { action: "reserve", attempt: fresh(16) })).code,
    409,
  );
  assert.equal((await call(owner, upload)).code, 200);
  await call(owner, { ...upload, data: randomBytes(128).toString("base64") });
  await call(owner, "verify");
  assert.equal((await call(buyer, download)).code, 403);
  await call(owner, {
    action: "deliver",
    payload: randomBytes(80).toString("base64"),
  });
  assert.equal((await call(owner, download)).code, 403);
  assert.equal((await call(buyer, download)).data.data, upload.data);
  assert.equal((await call(owner, upload)).code, 403);
});
