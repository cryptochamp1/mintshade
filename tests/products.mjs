// Disposable merchant, synthetic chain receipt and real SDK payment requests.
// Only asset/order APIs for newly generated, unshared random IDs can be reached.
// Explicit --live uses production storage. Nothing connects to a wallet or RPC.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes, createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { chromium } from "playwright";
import { keccak256, toHex, padHex, parseUnits } from "viem";
import { PoseidonHashService } from "@0xbow/privacy-pools-v2-sdk";
import { identity, profile } from "./sdk-fixture.mjs";
import { application } from "../server/start.mjs";
import { share, usdt } from "../src/paymentTerms.ts";
import {
  maxFile,
  checkFile,
  downloadAsset,
  safeLink,
} from "../src/products.ts";
import { digest } from "../src/orderStorage.ts";
const live = process.argv.includes("--live");
const folder = mkdtempSync(join(tmpdir(), "ms-products-"));
const server = live ? null : application({ data: folder });
if (server) await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = live
  ? "https://mintshade.vercel.app"
  : "http://127.0.0.1:" + server.address().port;
globalThis.location = new URL(origin);
globalThis.localStorage = {
  getItem(k) {
    return this[k] ?? null;
  },
  setItem(k, v) {
    this[k] = v;
  },
  removeItem(k) {
    delete this[k];
  },
};
const base = new URL("../src/", import.meta.url).href;
const hooks = registerHooks({
  resolve(name, context, next) {
    return next(
      context.parentURL?.startsWith(base) && /^\.\/[a-zA-Z]+$/.test(name)
        ? name + ".ts"
        : name,
      context,
    );
  },
  load(url, context, next) {
    const result = next(url, context);
    if (!url.startsWith(base) || !url.endsWith(".ts")) return result;
    let source = String(result.source);
    if (url.endsWith("publicPayment.ts"))
      source = source.replace("= reader,", "= globalThis.testReceipt,");
    return { ...result, source: "import.meta.env={};\n" + source };
  },
});
const app = await import("../src/settlement.ts");
const { transferData } = await import("../src/publicPayment.ts");
hooks.deregister();
const fresh = (n = 16) => randomBytes(n).toString("hex");
const account = profile(
  identity("0x" + fresh(20)),
  await PoseidonHashService.create(),
);
const allowed = new Set(),
  http = globalThis.fetch;
let interrupted = false;
const privateValue = "CANARY" + fresh();
globalThis.fetch = async (path, options) => {
  assert(allowed.has(path), "Unexpected network request");
  assert(!options.body.includes(privateValue));
  const data = JSON.parse(options.body);
  if (!interrupted && data.action === "upload") {
    interrupted = true;
    throw Error("Simulated network interruption");
  }
  const res = await http(new URL(path, origin), options);
  if (!res.ok && data.action === "upload")
    console.log("upload HTTP", res.status);
  return res;
};
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const widthErrors = [];
async function screen(link, width) {
  const page = await browser.newPage({
    viewport: { width, height: 860 },
    serviceWorkers: "block",
    hasTouch: width < 600,
  });
  page.on("pageerror", (e) => widthErrors.push(e.name));
  page.setDefaultTimeout(30000);
  await page.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (
      url.origin === origin &&
      (req.method() === "GET" ||
        (url.pathname === "/api/private/" + link.code &&
          ["read", "download"].includes(req.postDataJSON().action)))
    )
      return route.continue();
    return route.abort();
  });
  await page.goto(origin + "/#pay/" + link.fragment, {
    waitUntil: "domcontentloaded",
  });
  await page.locator(".buyer-invoice h2").first().waitFor();
  return page;
}
async function end(page) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "checkout overflow",
  );
  await page.close();
}
const quote = { block: "123", validUntil: Date.now() + 600000, shares: "2.4" };
async function issue(offer, renewCode) {
  const sale = await app.issue(account, {
    invoice: { offer, renewCode, store: "Isolated QA", acceptPublic: true },
    quote: { ...quote, validUntil: Date.now() + 600000 },
    title: offer.title,
    token: share,
    amount: quote.shares,
  });
  const link = app.parseLink(sale.fragment);
  assert(!sale.fragment.includes(privateValue));
  sale.backedUp = true;
  await app.saveSale(account, sale);
  allowed.add("./api/private/" + sale.code);
  return [sale, link];
}
async function denied(link) {
  const response = await fetch("./api/private/" + link.code, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + (await digest("buyer:" + link.key)),
    },
    body: JSON.stringify({ action: "download", index: 0 }),
  });
  assert.equal(response.status, 403);
}
async function run(product) {
  const size = process.argv.includes("--max") ? maxFile : 3000033;
  const data = product === "digital" ? randomBytes(size) : null;
  const offer = {
    kind: "product",
    product,
    id: fresh(),
    price: 2.5,
    title: "Test " + product,
    delivery: data ? "File" : "Manual",
    ...(data
      ? { upload: new File([data], "asset.zip"), filename: "asset.zip" }
      : {}),
    ...(product === "physical" ? { stock: 1 } : {}),
    ...(product === "license"
      ? { codes: [privateValue, privateValue + "2"] }
      : {}),
    ...(product === "access"
      ? { access: "https://example.org/" + privateValue }
      : {}),
  };
  let [sale, link] = await issue(offer);
  const original = link;
  const state = await app.service(link, "create", { sale });
  assert.equal(state.status, "Open");
  assert(!state.pending);
  const early = await app.reconcileOrder(account, sale, {
    notes: [],
    paymentRequests: [],
  });
  assert(!early.payload);
  await denied(link);
  if (product === "physical")
    await assert.rejects(issue(offer), /Out of stock/);
  if (product === "license") {
    const [second] = await issue(offer);
    assert.equal(second.invoice.offer.codes[0], privateValue + "2");
    await assert.rejects(issue(offer), /No unused keys/);
  }
  const open = await screen(link, 320);
  if (link.inbox) {
    await assert.rejects(
      app.service(link, "reserve", { attempt: fresh() }),
      /delivery details/,
    );
    await open.locator("[name=contact]").fill("Test contact");
    await open.locator("[name=request]").fill("Sample details");
    await open.getByText("Continue to payment").click();
    await open.getByText("Pay with", { exact: true }).waitFor();
  }
  await end(open);
  if (product === "donation") {
    const suggested = await app.service(link, "suggest", { suggestion: 3.25 });
    assert.equal(suggested.status, "Expired");
    assert.equal((await app.service(link, "read", { sale })).suggested, 3.25);
    const previous = link;
    [sale, link] = await issue({ ...offer, price: 3.25 }, sale.code);
    await app.service(link, "create", { sale });
    assert.equal((await app.service(previous, "read")).latest.price, "3.25");
    await assert.rejects(
      app.service(previous, "reserve", { attempt: fresh() }),
    );
  }
  const attempt = fresh();
  await app.service(link, "reserve", { attempt, details: privateValue });
  if (link.inbox) {
    assert.equal((await app.service(link, "read")).details, undefined);
    assert.equal(
      (await app.service(link, "read", { sale })).details,
      privateValue,
    );
  }
  const hash = "0x" + fresh(32),
    from = "0x" + fresh(20),
    blockHash = "0x" + fresh(32);
  const metadata = { from, to: usdt, blockNumber: 42n, blockHash };
  const receipt = {
    ...metadata,
    transactionHash: hash,
    status: "success",
    logs: [
      {
        address: usdt,
        transactionHash: hash,
        blockHash,
        topics: [
          keccak256(toHex("Transfer(address,address,uint256)")),
          padHex(from),
          padHex(account.ownerAddress),
        ],
        data: toHex(parseUnits(link.price, 18), { size: 32 }),
      },
    ],
  };
  globalThis.testReceipt = {
    getChainId: async () => 56,
    getTransaction: async () => ({
      ...metadata,
      hash,
      chainId: 56,
      input: transferData(link),
      value: 0n,
    }),
    getTransactionReceipt: async () => receipt,
    getBlock: async () => ({ hash: blockHash }),
    getBlockNumber: async () => 42n,
  };
  await app.service(link, "submit", { attempt, publicHash: hash });
  await assert.rejects(
    app.reconcileOrder(account, sale, {}),
    /three BNB Chain/,
  );
  assert.equal((await app.service(link, "read")).status, "Submitted");
  globalThis.testReceipt.getBlockNumber = async () => 44n;
  let result = await app.reconcileOrder(account, sale, {});
  if (link.inbox) {
    assert.equal(result.status, "Verified");
    result = await app.reconcileOrder(
      account,
      sale,
      {},
      true,
      undefined,
      "Track ABC",
    );
  }
  assert.equal(result.status, "Delivered");
  const delivered = await app.service(original, "read");
  const item = delivered.payload ? await app.getFile(link, delivered) : null;
  if (product === "license") assert.equal(item.license, privateValue);
  if (product === "access") assert.equal(item.access, offer.access);
  if (product === "physical") assert.equal(item.tracking, "Track ABC");
  const page = await screen(original, 1440);
  await page.locator("h2.green").waitFor();
  if (data) {
    assert(interrupted);
    await page.getByText("Decrypt file").click();
    const download = page.waitForEvent("download", { timeout: 240000 });
    await page.getByText("Download asset.zip").click({ timeout: 240000 });
    const file = await download;
    const sha = (value) => createHash("sha256").update(value).digest("hex");
    assert.equal(sha(readFileSync(await file.path())), sha(data));
    if (!live) {
      await assert.rejects(
        downloadAsset(
          { ...item.asset, filename: "renamed.zip" },
          link.code,
          link.key,
        ),
      );
      const [repeat, second] = await issue(sale.invoice.offer);
      assert.equal(
        (await app.service(second, "create", { sale: repeat })).status,
        "Open",
      );
      await denied(second);
    }
    console.log(
      "PASS encrypted browser download & SHA-256",
      data.length,
      "bytes",
    );
  }
  if (product === "license") await page.getByText("Copy key").waitFor();
  if (product === "access")
    assert.equal(
      await page.getByText("Open access link").getAttribute("href"),
      offer.access,
    );
  if (product === "physical") await page.getByText("Track ABC").waitFor();
  if (product === "donation")
    await page.getByText("Thank you for your support.").waitFor();
  await page.setViewportSize({ width: 320, height: 800 });
  await end(page);
  console.log("PASS", product, "buyer, verification guard & delivery");
}
try {
  assert.throws(() => checkFile("bad.exe", 500));
  assert.throws(() => checkFile("big.zip", maxFile + 1));
  assert.throws(() => safeLink("javascript:alert(1)"));
  for (const product of [
    "service",
    "license",
    "access",
    "physical",
    "donation",
    "digital",
  ]) {
    if (!process.env.ONLY || product === process.env.ONLY) await run(product);
  }
  assert.deepEqual(widthErrors, []);
  const password = "Synthetic data QA backup";
  const backup = await app.makeBackup(account, password);
  assert(!backup.includes(privateValue));
  await app.verifyBackup(account, backup, password);
  console.log("PASS encrypted backup · fixture receipts only");
} finally {
  await browser.close();
  server?.close();
  rmSync(folder, { recursive: true, force: true });
}
