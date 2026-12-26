import assert from "node:assert/strict";
import test from "node:test";
import {
  sdkRecord,
  checkSigner,
  migrateWalletStorage,
  merchantKey,
  receiptsPrefix,
} from "../src/walletStorage.ts";
import { bscTransport, defaultRpc, backupRpc } from "../src/bscRpc.mjs";
import { createPublicClient } from "viem";
import { bsc } from "viem/chains";

class BrowserStore {
  getItem(key) {
    return this[key] ?? null;
  }
  setItem(key, value) {
    this[key] = value;
  }
  removeItem(key) {
    delete this[key];
  }
}
const address = "0x" + "12".repeat(20),
  legacy = "mintshade.signer:" + address;
test("previous wallets retain the repeatability guard without a readable address", async () => {
  const s = new BrowserStore();
  s[legacy] = "first";
  const unexpected = async () => {
    throw Error("second signature not needed");
  };
  await assert.rejects(
    checkSigner(s, address, "changed", unexpected),
    /differs/,
  );
  assert.equal(s[legacy], "first");
  await checkSigner(s, address, "first", unexpected);
  assert.equal(s.getItem(legacy), null);
  assert(!JSON.stringify(s).includes(address));
  await checkSigner(s, address, "first", unexpected);
  await assert.rejects(
    checkSigner(s, address, "changed", unexpected),
    /differs/,
  );
});
test("new wallet denies unstable signatures and never saves the old key", async () => {
  const s = new BrowserStore();
  await assert.rejects(
    checkSigner(s, address, "first", async () => false),
    /repeatable/,
  );
  assert.deepEqual(Object.keys(s), []);
  await checkSigner(s, address, "first", async () => true);
  assert(!Object.keys(s).some((k) => k.includes(address)));
});
test("encrypted data migration preserves records and is safe to resume", () => {
  const store = new BrowserStore();
  const key = "test wallet key",
    old = "mintshade.receipts.v1:56:" + address + ":a";
  store[old] = "order";
  store["mintshade.merchant.v1:56:" + address] = "seller";
  store["mintshade:v2:56:" + address + "::notes:" + address] = "notes";
  store.other = "untouched";
  const next = migrateWalletStorage(store, address, key);
  assert(!JSON.stringify(store).includes(address));
  assert(!JSON.stringify(store).includes(key));
  assert.equal(store[next + ":" + sdkRecord("notes:" + address)], "notes");
  assert.equal(store[merchantKey(key)], "seller");
  assert.equal(store[receiptsPrefix(key) + "a"], "order");
  assert.equal(store.other, "untouched");
  assert.equal(migrateWalletStorage(store, address, key), next);
  store[old] = "different";
  assert.throws(() => migrateWalletStorage(store, address, key), /Conflicting/);
  assert.equal(store[old], "different");
  assert.equal(store[receiptsPrefix(key) + "a"], "order");
  const full = new BrowserStore();
  full[old] = "keep";
  full.setItem = () => {
    throw Error("quota");
  };
  assert.throws(() => migrateWalletStorage(full, address, key), /quota/);
  assert.equal(full[old], "keep");
});
test("RPC reads recover from 403, respect custom endpoints and surface complete outage", async (t) => {
  let calls = [],
    available = true;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push(String(url));
    if (String(url).startsWith(backupRpc) && available) {
      return Response.json({
        jsonrpc: "2.0",
        id: JSON.parse(init.body).id,
        result: "0x38",
      });
    }
    return new Response("Unavailable", { status: 403 });
  });
  const read = (url) =>
    createPublicClient({
      chain: bsc,
      transport: bscTransport(url),
    }).getChainId();
  assert.equal(await read(), 56);
  assert.deepEqual(
    calls.map((x) => new URL(x).host),
    [defaultRpc, backupRpc].map((x) => new URL(x).host),
  );
  calls = [];
  available = false;
  await assert.rejects(read());
  assert.equal(calls.length, 2);
  calls = [];
  await assert.rejects(read("https://custom.invalid"));
  assert(
    calls.length > 0 &&
      calls.every((x) => x.startsWith("https://custom.invalid")),
  );
});

test("a sealed v2 SDK note with the owner in its key reopens after migration", async (t) => {
  const { EncryptedStorageService, LocalStorageService } =
    await import("@0xbow/privacy-pools-v2-sdk");
  const store = new BrowserStore();
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: store,
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  const passphrase = "disposable sdk storage test credential";
  const name = "v1:note-manager:56:" + address;
  const old = new EncryptedStorageService({
    passphrase,
    inner: new LocalStorageService({
      prefix: "mintshade:v2:56:" + address + ":",
    }),
  });
  const payload = { notes: ["private test record"], syncCursor: "0x25" };
  await old.set(name, payload);
  assert(Object.keys(store).some((k) => k.endsWith(name)));
  const prefix = migrateWalletStorage(store, address, "disposable order key");
  const inner = new LocalStorageService({ prefix });
  const migrated = new EncryptedStorageService({
    passphrase,
    inner: { get: (key) => inner.get(sdkRecord(key)) },
  });
  assert(!JSON.stringify(store).includes(address));
  assert(!JSON.stringify(store).includes(payload.notes[0]));
  assert.deepEqual(await migrated.get(name), payload);
});

test("BNB log ranges are contiguous, bounded and retried without partial results", async (t) => {
  const calls = [];
  let rejectSmall = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const {
      id,
      params: [filter],
    } = JSON.parse(init.body);
    assert.equal(filter.address, address);
    assert.deepEqual(filter.topics, ["0x1234"]);
    const start = Number(filter.fromBlock),
      end = Number(filter.toBlock);
    const wide = String(url).startsWith(backupRpc);
    calls.push([wide, start, end]);
    assert(end - start < (wide ? 500 : 25));
    if ((wide && start > 500) || (rejectSmall && start === 526))
      return new Response("Unavailable", { status: 503 });
    return Response.json({ id, jsonrpc: "2.0", result: [start, end] });
  });
  const read = () =>
    bscTransport()({ chain: bsc }).request({
      method: "eth_getLogs",
      params: [
        { address, topics: ["0x1234"], fromBlock: "0x1", toBlock: "0x216" },
      ],
    });
  assert.deepEqual(await read(), [1, 500, 501, 525, 526, 534]);
  assert.deepEqual(calls, [
    [true, 1, 500],
    [true, 501, 534],
    [false, 501, 525],
    [false, 526, 534],
  ]);
  rejectSmall = true;
  await assert.rejects(read());
});
