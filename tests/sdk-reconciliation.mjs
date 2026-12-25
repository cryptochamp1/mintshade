import { target } from "./pg-harness.mjs";
// Offline integration. The SDK creates, encrypts, restores and discovers notes.
// Vault events and association-set membership are fixtures. Nothing is sent.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { PoseidonHashService } from "@0xbow/privacy-pools-v2-sdk";
import { toHex } from "viem";
import { identity, profile, encryptedTransfer } from "./sdk-fixture.mjs";
import { share } from "../src/paymentTerms.ts";

// Node 24 loads TypeScript natively. Supply only Vite's import.meta.env and
// extension resolution so this exercises the same browser functions as production.
async function loadSettlement() {
  const base = new URL("../src/", import.meta.url).href;
  const hooks = registerHooks({
    resolve(name, context, next) {
      const local =
        context.parentURL?.startsWith(base) && /^\.\/[a-zA-Z]+$/.test(name);
      return next(local ? name + ".ts" : name, context);
    },
    load(url, context, next) {
      const result = next(url, context);
      if (!url.startsWith(base) || !url.endsWith(".ts")) return result;
      return {
        ...result,
        source:
          'import.meta.env = {VITE_BSC_RPC:"https://offline.invalid"};\n' +
          result.source,
      };
    },
  });
  try {
    return await import("../src/settlement.ts");
  } finally {
    hooks.deregister();
  }
}

function browserStorage() {
  return {
    getItem(k) {
      return this[k] ?? null;
    },
    setItem(k, v) {
      this[k] = v;
    },
  };
}

test("SDK invoice survives merchant interruption and reconciles only the expected encrypted note", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("No network in this test");
  });
  const save = new Map(
    ["location", "localStorage"].map((k) => [
      k,
      Object.getOwnPropertyDescriptor(globalThis, k),
    ]),
  );
  const set = (k, value) =>
    Object.defineProperty(globalThis, k, { configurable: true, value });
  t.after(() => {
    for (const [k, d] of save)
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
  });
  set("location", new URL("https://offline.invalid"));
  set("localStorage", browserStorage());
  const app = await loadSettlement();
  const hash = await PoseidonHashService.create();
  const merchant = identity("0x" + "11".repeat(20));
  const payer = identity("0x" + "22".repeat(20));
  const original = profile(merchant, hash);
  const title = "Studio work";
  const amount = "12.125";
  const quote = {
    shares: amount,
    validUntil: Date.now() + 600000,
    block: "134217727",
  };
  const invoice = {
    store: "Studio",
    offer: { title, price: 13.0, kind: "invoice" },
  };
  const sale = await app.issue(original, {
    title,
    amount,
    token: share,
    invoice,
    quote,
  });
  const { request, deadline } = app.parseLink(sale.fragment);
  assert.equal(deadline, quote.validUntil);
  assert.equal(request.paymentId, sale.paymentId);
  assert.equal(request.noteSecretsMap, undefined);
  assert.equal(request.paymentPrivKey, undefined);
  const password = "synthetic merchant backup for this test";
  const backup = await app.makeBackup(original, password);
  assert.equal(backup.includes(sale.fragment), false);
  assert.equal(backup.includes(sale.owner), false);

  // The seller closes their first browser. The buyer uses only the public link.
  set("localStorage", browserStorage());
  const sender = profile(payer, hash);
  const vault = encryptedTransfer(sender, request);
  const empty = profile(merchant, hash, vault);
  const scan = async (p) => {
    await p.discovery.discoverNotes({ fromBlock: "0x0" });
    return p.session.exportAccount();
  };
  assert.equal(
    (await scan(empty)).notes.length,
    0,
    "Wallet alone lacks request slots",
  );
  const restored = profile(merchant, hash, vault);
  await app.restoreBackup(restored, backup, password);
  assert.deepEqual(await app.loadSales(restored), [sale]);
  assert.equal(
    app.matchNote(
      await restored.session.exportAccount(),
      request,
      merchant.ownerAddress,
    ),
    undefined,
  );
  const snapshot = await scan(restored);
  assert.equal(
    snapshot.notes.length,
    1,
    "Duplicate log must not create duplicate notes",
  );
  assert.equal(snapshot.paymentRequests[0].status, "FULFILLED");
  const note = app.matchNote(snapshot, request, merchant.ownerAddress);
  assert.equal(note.status, "ACTIVE");
  assert.equal(note.commitment, vault.commitment);
  assert.equal(note.txHash, vault.note.txHash);
  assert.equal(BigInt(note.tokenId), BigInt(share));
  assert.equal(BigInt(note.value), BigInt(request.amount));
  assert.throws(() => app.matchNote(snapshot, request, payer.ownerAddress));
  const repeated = await scan(restored);
  assert.equal(repeated.notes.length, 1);
  assert.deepEqual(repeated.paymentRequests[0].fulfilledByCommitments, [
    vault.commitment,
  ]);

  // A valid encrypted note with the right slot can still be an underpayment.
  // The SDK marks it FULFILLED. The application must withhold delivery.
  set("localStorage", browserStorage());
  const short = encryptedTransfer(
    sender,
    request,
    toHex(BigInt(request.amount) - 1n),
  );
  const underpaid = profile(merchant, hash, short);
  await app.restoreBackup(underpaid, backup, password);
  const wrong = await scan(underpaid);
  assert.equal(wrong.paymentRequests[0].status, "FULFILLED");
  assert.throws(
    () => app.matchNote(wrong, request, merchant.ownerAddress),
    /mismatch/,
  );
});

test("private seller identity, refreshed SDK quote, resumable checkout and differential backup stay bound to one order", async (t) => {
  const { createServer } = await import("node:http");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { privateOrders } = await import("../server/private.mjs");
  const folder = mkdtempSync(join(tmpdir(), "mintshade-refresh-"));
  const orders = privateOrders(target(t, folder));
  const server = createServer(orders);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const saved = new Map(
    ["location", "localStorage"].map((k) => [
      k,
      Object.getOwnPropertyDescriptor(globalThis, k),
    ]),
  );
  const set = (k, value) =>
    Object.defineProperty(globalThis, k, { configurable: true, value });
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    orders.close();
    rmSync(folder, { recursive: true, force: true });
    for (const [k, d] of saved)
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const http = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (uri, options) => {
    assert.match(uri, /^\.\/api\/private\/[a-f0-9]{32}$/);
    assert.doesNotMatch(
      options.body,
      /our secret|research.pdf|proof of concept|reserved file/,
    );
    return http(origin + "/" + uri.split("/").at(-1), options);
  });
  set("location", new URL(origin));
  set("localStorage", browserStorage());
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const app = await loadSettlement();
  const { readAsset } = await import("../src/orderStorage.ts");
  const hash = await PoseidonHashService.create();
  const merchant = identity("0x" + "66".repeat(20));
  const account = profile(merchant, hash);
  const password = "test encrypted vault independent password";
  const title = "Research";
  const file = "data:application/pdf;base64," + btoa("reserved file");
  const invoice = {
    store: "Studio",
    offer: {
      title,
      price: 26,
      kind: "invoice",
      id: "inv001",
      file,
      filename: "research.pdf",
      internalNote: "our secret",
      customerId: "proof of concept",
      due: "2030-02-01",
    },
  };
  const create = (amount, invoice) =>
    app.issue(account, {
      title,
      token: share,
      amount,
      invoice,
      quote: { shares: amount, validUntil: now + 60000, block: "123" },
    });
  const sale = await create("25.5", invoice);
  sale.backedUp = true;
  await app.saveSale(account, sale);
  const link = app.parseLink(sale.fragment);
  assert.equal(link.due, "2030-02-01");
  assert.equal(sale.invoice.offer.file, undefined);
  assert.ok(sale.attachment);
  assert.doesNotMatch(
    JSON.stringify(localStorage),
    /our secret|research.pdf|proof of concept|reserved file/,
  );
  assert.doesNotMatch(sale.fragment, /secret|research.pdf|proof/);
  const published = await app.service(link, "create", { sale });
  assert.match(published.fingerprint, /^[A-F0-9]{32}$/);
  await app.pinSeller(link, published.fingerprint);
  assert.equal((await app.service(link, "read")).knownSeller, true);
  const base = await app.makeBackup(account, password);
  assert.deepEqual(await app.verifyBackup(account, base, password), {
    orders: 1,
    attachments: 1,
    incremental: false,
  });
  const damaged = JSON.parse(base);
  damaged.ciphertext =
    (damaged.ciphertext.startsWith("A") ? "B" : "A") +
    damaged.ciphertext.slice(1);
  await assert.rejects(
    app.verifyBackup(account, JSON.stringify(damaged), password),
    /did not verify/,
  );
  await assert.rejects(
    app.verifyBackup(account, base, "incorrect password"),
    /did not verify/,
  );
  const refresh = { ...sale.invoice, renewCode: sale.code };
  await assert.rejects(create("25.4", refresh), /Only expired/);
  now += 70000;
  assert.equal((await app.service(link, "refresh")).requested, true);
  assert.equal((await app.service(link, "read", { sale })).requested, true);
  const replacement = await create("25.4", refresh);
  replacement.backedUp = true;
  await app.saveSale(account, replacement);
  assert.equal(app.shareURL(replacement), app.shareURL(sale));
  assert.notEqual(replacement.paymentId, sale.paymentId);
  assert.equal(replacement.createdAt, sale.createdAt);
  assert.deepEqual(replacement.superseded, [sale.paymentId]);
  const current = app.parseLink(replacement.fragment);
  const status = await app.service(current, "create", { sale: replacement });
  assert.equal(status.status, "Open");
  assert.equal(status.fingerprint, published.fingerprint);
  const { latest } = await app.service(link, "read");
  assert.equal(latest.deadline, current.deadline);
  assert.equal(latest.amount, "25.4");
  assert.equal(latest.fragment, sale.fragment);
  assert.equal(latest.currentFragment, replacement.fragment);
  assert.equal(latest.price, link.price);
  await assert.rejects(
    app.service(link, "reserve", { attempt: "1".repeat(32) }),
    /quote changed/,
  );
  const attempt = "2".repeat(32);
  assert.equal(
    (await app.service(latest, "reserve", { attempt })).status,
    "Reserved",
  );
  const tx = "0x" + "ca".repeat(32);
  await app.rememberSubmission(latest, tx);
  const reloaded = (await app.service(link, "read")).latest;
  const savedAttempt = await app.readAttempt(reloaded);
  assert.equal(savedAttempt.hash, tx);
  assert.equal(savedAttempt.attempt, attempt);
  assert.equal(JSON.stringify(localStorage).includes(tx), false);
  assert.equal(
    (await app.service(reloaded, "submit", { attempt: savedAttempt.attempt }))
      .status,
    "Submitted",
  );
  await assert.rejects(
    app.service(reloaded, "reserve", { attempt: "3".repeat(32) }),
  );
  assert.throws(() => app.redactedReceipt(reloaded, { status: "Submitted" }));
  const summary = app.redactedReceipt(reloaded, {
    status: "Verified",
    updatedAt: now,
  });
  assert.match(summary, /Verified/);
  for (const field of [
    tx,
    invoice.store,
    file,
    link.key,
    link.code,
    title,
    link.price,
    current.amount,
    current.request.paymentId,
  ])
    assert.equal(summary.includes(field), false);
  const delta = await app.makeBackup(account, password, base);
  await assert.rejects(
    app.verifyBackup(account, delta, password),
    /matching full backup/,
  );
  assert.deepEqual(await app.verifyBackup(account, delta, password, base), {
    orders: 1,
    attachments: 1,
    incremental: true,
  });
  set("localStorage", browserStorage());
  const restored = profile(merchant, hash);
  await app.restoreBackup(restored, delta, password, base);
  const [copy] = await app.loadSales(restored);
  assert.deepEqual(copy, replacement);
  assert.equal(await readAsset(restored.orderKey, copy.attachment), file);
  assert.equal(
    (await restored.session.exportAccount()).paymentRequests.length,
    2,
  );
});
