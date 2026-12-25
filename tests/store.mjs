import { target } from "./pg-harness.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { shop } from "../server/shop.mjs";

test("store authorization, immutable quote, replay, one-use invoice and refund", async (t) => {
  mkdirSync("build", { recursive: true });
  const app = shop(target(t, mkdtempSync("build/test-store-")));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const token = randomBytes(16).toString("hex");
  const sid = createHash("sha256").update(token).digest("hex").slice(0, 32);
  const ref = () => randomBytes(16).toString("hex");
  const api = async (action, body, access = false) => {
    const r = await fetch(
      "http://127.0.0.1:" + server.address().port + "/" + action + "/" + sid,
      {
        method: body ? "POST" : "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: access ? "Bearer " + token : "",
        },
        body: JSON.stringify(body),
      },
    );
    return { status: r.status, data: await r.json() };
  };
  const item = {
    id: ref(),
    title: "Sample",
    image: "",
    price: 20,
    active: true,
    kind: "product",
    file: "demo payload",
  };
  const invoice = { ...item, id: ref(), kind: "invoice", file: undefined };
  assert.equal((await api("manage")).status, 403);
  assert.equal(
    (await api("manage", { store: "North", offers: [item, invoice] }, true))
      .status,
    200,
  );
  const links = (await api("shop")).data.offers;
  assert.equal(links.length, 1);
  assert.equal(links[0].file, undefined);
  const order = { offer: item.id, id: ref(), price: 20 };
  assert.equal((await api("shop", { ...order, price: 0.01 })).status, 409);
  const [one, two] = await Promise.all([
    api("shop", order),
    api("shop", order),
  ]);
  assert.deepEqual(one, two);
  assert.equal(one.data.file, item.file);
  assert.equal((await api("manage", undefined, true)).data.orders.length, 1);
  const refund = { id: order.id, status: "Refunded" };
  assert.equal((await api("update", refund)).status, 403);
  assert.equal((await api("update", refund, true)).status, 200);
  assert.equal((await api("shop", order)).data.file, null);
  assert.equal((await api("update", refund, true)).status, 400);
  assert.equal(
    (await api("shop", { ...order, id: ref(), offer: invoice.id })).status,
    200,
  );
  assert.equal(
    (await api("shop", { ...order, id: ref(), offer: invoice.id })).status,
    409,
  );
});
