// A synthetic signed link and read-only status response exercise the deployed
// client without creating an order or accessing a user's wallet.
import { chromium } from "playwright";
import { createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { encodeRequest, share } from "../src/paymentTerms.ts";
import { defaultRpc, backupRpc } from "../src/bscRpc.mjs";
import { parseUnits, toHex } from "viem";
const base = process.env.BASE_URL || "http://localhost:3000";
const origin = new URL(base).origin;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const bytes = (n) => randomBytes(n).toString("hex");
const wallet = "0x" + bytes(20);
const alg = { name: "ECDSA", namedCurve: "P-256" };
const pair = await crypto.subtle.generateKey(alg, true, ["sign", "verify"]);
const base64 = (b) => Buffer.from(b).toString("base64");
const merchant = base64(await crypto.subtle.exportKey("raw", pair.publicKey));
const field = (n) => toHex(n, { size: 32 });
const failures = [];
try {
  for (const [width, settle] of [
    [320, "USDT"],
    [390, "ppUSDT"],
    [1440, "USDT"],
    [1024, "ppUSDT"],
  ]) {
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
      settle,
      payTo: "0x" + bytes(20),
      merchant,
    });
    const body = encoded + "?" + params;
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      pair.privateKey,
      new TextEncoder().encode(body),
    );
    params.set("signature", base64(signature));
    const fragment = encoded + "?" + params;
    const digest = createHash("sha256").update(fragment).digest("hex");
    const p = await browser.newPage({
      viewport: { width, height: 860 },
      hasTouch: width < 600,
      serviceWorkers: "block",
    });
    p.on("pageerror", (e) => failures.push(e.message));
    await p.route("**/*", (r) => {
      const req = r.request(),
        u = new URL(req.url());
      if (req.method() === "GET" && u.origin === origin) return r.continue();
      if (
        req.method() === "POST" &&
        u.pathname === "/api/private/" + params.get("id") &&
        req.postDataJSON().action === "read"
      )
        return r.fulfill({
          json: { status: "Open", digest, expiresAt, updatedAt: Date.now() },
        });
      if (
        [defaultRpc, backupRpc].includes(u.origin) &&
        req.method() === "POST" &&
        req.postDataJSON().method === "eth_call" &&
        req.postDataJSON().params[0].data.startsWith("0x70a08231")
      )
        return r.continue();
      failures.push(req.method() + " " + u.origin);
      return r.abort();
    });
    await p.addInitScript((address) => {
      sessionStorage.setItem("seen", "1");
      window.blocked = [];
      window.ethereum = {
        request: async ({ method }) => {
          if (method === "eth_chainId") return "0x38";
          if (method === "eth_accounts" || method === "eth_requestAccounts")
            return [address];
          window.blocked.push(method);
          throw Error("Denied");
        },
      };
    }, wallet);
    await p.goto(origin + "/#pay/" + fragment, {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    const options = p.locator(".pay-options button");
    await options.first().waitFor({ timeout: 60000 });
    const fits = async () =>
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll(".pay-options button")].every(
              (b) => b.getBoundingClientRect().height >= 44,
            ),
        ),
      );
    await fits();
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + "/checkout-" + width + ".png",
        fullPage: true,
      });
    await options.last().click();
    await p.getByText(/Spend screened/).waitFor();
    await fits();
    await options.first().click();
    await p.getByText("Connect browser wallet", { exact: true }).click();
    await p.getByText("Review 25.00 USDT", { exact: true }).waitFor();
    await fits();
    if (process.env.CHECK_PUBLIC_READ === "1") {
      await p.getByText("Review 25.00 USDT", { exact: true }).click();
      await p.getByText(/Insufficient USDT/).waitFor();
    }
    await options.last().click();
    await p.getByText("Unlock private balance").waitFor();
    await fits();
    assert.deepEqual(await p.evaluate(() => window.blocked), []);
    await p.close();
    console.log(
      "PASS",
      width,
      settle,
      "signed fixture, both buyer choices, no writes or signing",
    );
  }
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
}
