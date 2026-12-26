// Read-only mobile bridge smoke test. The merchant link is synthetic, status
// reads are intercepted and the disposable signer only supports key derivation.
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { chromium } from "playwright";
import { parseUnits, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeRequest, share } from "../src/paymentTerms.ts";
import { defaultRpc, backupRpc } from "../src/bscRpc.mjs";
import {
  adapter,
  navigate,
  openCheckout,
} from "../mobile/native/src/adapter.ts";
import { start, origin } from "../mobile/native/src/policy.ts";
const bytes = (n) => randomBytes(n).toString("hex");
const b64 = (b) => Buffer.from(b).toString("base64");
const alg = { name: "ECDSA", namedCurve: "P-256" };
const keys = await crypto.subtle.generateKey(alg, true, ["sign", "verify"]);
const field = (n) => toHex(n, { size: 32 });
const expiresAt = Date.now() + 600000;
const encoded = encodeRequest({
  paymentId: field(1n),
  tag: field(2n),
  paymentPubKey: field(3n),
  noteAddressHashes: [field(4n)],
  amount: toHex(parseUnits("24", 18)),
  expiresAt: toHex(expiresAt),
  tokenId: share,
});
const params = new URLSearchParams({
  id: bytes(16),
  k: bytes(32),
  item: "Studio session",
  store: "Example Studio",
  usdt: "25.00",
  block: "123",
  settle: "ppUSDT",
  payTo: "0x" + bytes(20),
  merchant: b64(await crypto.subtle.exportKey("raw", keys.publicKey)),
});
const body = encoded + "?" + params;
params.set(
  "signature",
  b64(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      keys.privateKey,
      new TextEncoder().encode(body),
    ),
  ),
);
const fragment = encoded + "?" + params;
const digest = createHash("sha256").update(fragment).digest("hex");
const signer = privateKeyToAccount(generatePrivateKey());
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const blocked = [];
let derives = 0;
try {
  const p = await browser.newPage({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(60000);
  p.on("pageerror", (err) => blocked.push(err.name));
  await p.exposeFunction("stub", async ({ method, params }) => {
    if (["eth_accounts", "eth_requestAccounts"].includes(method))
      return [signer.address];
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_signTypedData_v4") {
      const prompt = JSON.parse(params[1]);
      assert.equal(prompt.primaryType, "SecretDerivation");
      derives++;
      return signer.signTypedData(prompt);
    }
    blocked.push(method);
    throw Error("Forbidden wallet request");
  });
  await p.addInitScript(() => {
    window.ethereum = { request: window.stub };
    sessionStorage.setItem("seen", "1");
    window.messages = [];
    window.ReactNativeWebView = {
      postMessage: (data) => window.messages.push(JSON.parse(data)),
    };
  });
  await p.route("**/*", (r) => {
    const req = r.request(),
      u = new URL(req.url());
    if (u.origin === origin && req.method() === "GET") {
      if (
        process.env.MOBILE_WEB_DIR &&
        (u.pathname === "/" || u.pathname.startsWith("/assets/"))
      )
        return r.fulfill({
          path:
            process.env.MOBILE_WEB_DIR +
            (u.pathname === "/" ? "/index.html" : u.pathname),
        });
      return r.continue();
    }
    if (
      u.origin === origin &&
      u.pathname === "/api/private/" + params.get("id") &&
      req.method() === "POST" &&
      req.postDataJSON().action === "read"
    )
      return r.fulfill({
        json: { status: "Open", digest, expiresAt, updatedAt: Date.now() },
      });
    if (
      [defaultRpc, backupRpc].includes(u.origin) &&
      (req.method() === "OPTIONS" ||
        (req.method() === "POST" &&
          [
            "eth_chainId",
            "eth_getCode",
            "eth_getBalance",
            "eth_getLogs",
            "eth_call",
            "eth_blockNumber",
            "eth_getBlockByNumber",
          ].includes(req.postDataJSON().method)))
    )
      return r.continue();
    if (u.origin === "https://api-v2.0xbow.io" && req.method() === "GET")
      return r.continue();
    blocked.push(req.method() + " " + u.origin);
    return r.abort();
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const command = (name) => p.evaluate(navigate(name));
  const event = (kind) =>
    p.waitForFunction(
      (kind) => window.messages.some((m) => m.kind === kind),
      kind,
    );
  await p.goto(start, { waitUntil: "domcontentloaded" });
  await p.evaluate(adapter);
  await event("ready");
  await click("Connect browser wallet");
  await p.waitForFunction(() =>
    window.messages.some(
      (m) => m.kind === "wallet" && !m.busy && m.usdt === "0" && m.gas === "0",
    ),
  );
  const address = signer.address.toLowerCase();
  const before = derives;
  assert(before > 0);
  await command("Mask");
  await p.waitForFunction(() => window.messages.at(-1).hidden);
  const masked = await p.evaluate(() => window.messages.at(-1));
  assert.equal(masked.address.toLowerCase(), address);
  assert(!masked.privateUsd && !masked.gas && !masked.usdt);
  await command("Unmask");
  await p.waitForFunction(() => window.messages.at(-1).usdt === "0");
  console.log("PASS structured balance, mask and unmask");
  await p.evaluate(openCheckout(start + "#pay/invalid"));
  await event("invalid");
  assert.equal(p.url(), start);
  await p.evaluate(openCheckout(start + "#pay/" + fragment));
  await event("opened");
  await click("Use connected wallet");
  await p.getByText("Review 25.00 USDT", { exact: true }).waitFor();
  await p.locator(".pay-options button").last().click();
  await p.getByText(/Spend screened/).waitFor();
  assert.equal(await p.locator(".sign-in").count(), 0);
  assert.equal(await p.locator("dialog[open]").count(), 0);
  assert.equal(derives, before);
  await command("CloseCheckout");
  await event("closed");
  await p.locator(".studio").waitFor();
  assert.equal(p.url(), start);
  assert.equal(
    (
      await p.evaluate(
        () => window.messages.filter((m) => m.kind === "wallet").at(-1).address,
      )
    ).toLowerCase(),
    address,
  );
  console.log(
    "PASS same-session public and private checkout and return without new login or signing",
  );
  for (const [route, selector] of [
    ["Earn", ".earn-info"],
    ["Redeem", ".earn-body button[aria-pressed=true]"],
    ["Orders", ".order-search, .studio-title h1"],
    ["Invoice", "dialog[open]"],
  ]) {
    await command(route);
    if (route === "Orders")
      await p.waitForFunction(
        () =>
          document.querySelector(".studio-title h1")?.textContent === "Orders",
      );
    if (route === "Redeem")
      await p.waitForFunction(() =>
        Array.from(
          document.querySelectorAll(".earn-body button[aria-pressed=true]"),
        ).some((b) => b.textContent.includes("Redeem")),
      );
    await p.locator(selector).first().waitFor();
  }
  await p.evaluate(openCheckout(start + "#pay/" + fragment));
  await event("unavailable");
  assert.equal(p.url(), start);
  await click("Close");
  await p.evaluate(() => {
    localStorage.setItem("mintshade.login:fixture", "session");
    localStorage.setItem("mintshade.merchant.v2:56:fixture", "sealed");
  });
  await command("Logout");
  await event("signedOut");
  assert.deepEqual(
    await p.evaluate(() => [
      localStorage.getItem("mintshade.login:fixture"),
      localStorage.getItem("mintshade.merchant.v2:56:fixture"),
    ]),
    [null, "sealed"],
  );
  assert.deepEqual(blocked, []);
  console.log(
    "PASS Earn, Redeem, invoice review guard, logout and no write requests",
  );
} finally {
  await browser.close();
}
