import { toFunctionSelector } from "viem";
import { keystore } from "../src/bscHistory.ts";
import { vault } from "../src/checkChain.mjs";
import { checkEarn } from "./earn-ui.mjs";
import { defaultRpc, backupRpc } from "../src/bscRpc.mjs";
import { chromium } from "playwright";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import assert from "node:assert/strict";
const treeCheck = process.env.CHECK_INDEX === "1";
const estimateCheck = process.env.CHECK_GAS === "1";
const networkCheck = process.env.CHECK_BNB_LOGIN === "1";
const checkBackup = networkCheck && process.env.CHECK_BNB_BACKUP === "1";
let primaryCalls = 0,
  backupCalls = 0;
const signer = privateKeyToAccount(generatePrivateKey());
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const touch = networkCheck && process.env.CHECK_TOUCH === "1";
const sync = networkCheck && process.env.CHECK_EMPTY_SYNC === "1";
const p = await browser.newPage(
  touch
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : {},
);
const blocked = [];
const errors = [];
p.on("pageerror", (e) => errors.push(e.name));
try {
  p.setDefaultTimeout(60000);
  p.on("pageerror", (e) => console.log(e.message, e.stack?.slice(0, 200)));
  await p.exposeFunction("stub", async ({ method, params }) => {
    if (method === "eth_requestAccounts" || method === "eth_accounts")
      return [signer.address];
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_signTypedData_v4") {
      const prompt = JSON.parse(params[1]);
      assert.equal(prompt.primaryType, "SecretDerivation");
      return signer.signTypedData(prompt);
    }
    blocked.push(method);
    throw Error("Unsupported method " + method);
  });
  await p.addInitScript(() => {
    window.ethereum = { request: window.stub };
  });
  const responses = [];
  const verified = new Set(),
    tails = new Set();
  p.on("response", async (r) => {
    if (
      !treeCheck ||
      r.request().method() !== "POST" ||
      ![defaultRpc, backupRpc].includes(new URL(r.url()).origin)
    )
      return;
    const { method, params } = r.request().postDataJSON(),
      filter = params?.[0];
    if (
      method === "eth_call" &&
      filter?.data?.startsWith(toFunctionSelector("isKnownRoot(uint256)"))
    ) {
      const reply = await r.json().catch(() => null);
      if (reply?.result && BigInt(reply.result) === 1n)
        verified.add(filter.to.toLowerCase());
    }
    if (
      method === "eth_getLogs" &&
      filter?.fromBlock &&
      filter?.toBlock &&
      BigInt(filter.fromBlock) > 119401440n &&
      BigInt(filter.toBlock) - BigInt(filter.fromBlock) < 500n
    ) {
      const reply = await r.json().catch(() => null);
      if (Array.isArray(reply?.result)) tails.add(filter.address.toLowerCase());
    }
  });
  const origin = new URL(process.env.BASE_URL || "http://localhost:3000")
    .origin;
  p.on("response", (r) => {
    if (
      [defaultRpc, backupRpc].some((endpoint) =>
        r.url().startsWith(endpoint),
      ) &&
      r.request().method() === "POST"
    )
      responses.push(r.status());
  });
  await p.route(/^https:\/\//, (r) => {
    const request = r.request();
    const url = request.url();
    if (
      sync &&
      new URL(url).origin === "https://api-v2.0xbow.io" &&
      request.method() === "GET"
    )
      return r.continue();
    if (new URL(url).origin === origin && request.method() === "GET")
      return r.continue();
    if (
      networkCheck &&
      [defaultRpc, backupRpc].some((endpoint) => url.startsWith(endpoint))
    ) {
      if (request.method() === "OPTIONS") return r.continue();
      if (checkBackup && url.startsWith(defaultRpc)) {
        primaryCalls++;
        return r.fulfill({ status: 403, body: "Simulated primary outage" });
      }
      if (url.startsWith(backupRpc)) backupCalls++;
      if (
        [
          "eth_chainId",
          "eth_getCode",
          "eth_getBalance",
          "eth_estimateGas",
          "eth_gasPrice",
          "eth_getLogs",
          "eth_call",
          "eth_blockNumber",
          "eth_getBlockByNumber",
        ].includes(request.postDataJSON()?.method)
      )
        return r.continue();
      return r.abort();
    }
    if (r.request().url() === "https://api-v2.0xbow.io/public-key")
      return r.fulfill({
        json: {
          publicKey:
            "0x3f651e2321b9b78c3690064b025b610942cbf755e28d44726378cf853cfd8f34",
        },
      });
    if (r.request().url().startsWith(defaultRpc)) {
      primaryCalls++;
      return r.fulfill({ status: 403, body: "Provider unavailable" });
    }
    if (
      r.request().method() === "POST" &&
      r.request().url().startsWith(backupRpc)
    ) {
      backupCalls++;
      const { id } = r.request().postDataJSON();
      return r.fulfill({
        json: {
          jsonrpc: "2.0",
          id,
          result:
            "0x" +
            [1n, 20000000000000000n, 0n, 2000000000000000000n]
              .map((v) => v.toString(16).padStart(64, "0"))
              .join(""),
        },
      });
    }
    return r.abort();
  });
  await p.goto(
    (process.env.BASE_URL || "http://localhost:3000") +
      (process.env.VITE_LIVE_ONLY === "1" ? "/#app" : "/#demo"),
  );
  const click = async (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  if (process.env.VITE_LIVE_ONLY === "1") {
    await p
      .getByRole("button", { name: "Team console", exact: true })
      .waitFor();
    assert.equal(
      await p.getByRole("button", { name: "Back to demo" }).count(),
      0,
    );
  } else {
    await click("Connect wallet");
    await click("Continue to live wallet");
  }
  await click("Connect browser wallet");
  await p.locator(".live .tabs, .error").first().waitFor();
  console.log("Connected", (await p.locator("body").innerText()).slice(0, 510));
  if (networkCheck) {
    await p
      .locator(".wallet-nav")
      .getByRole("button", { name: "Deposit", exact: true })
      .click();
    await p
      .getByText("Registration required", { exact: true })
      .first()
      .waitFor({ timeout: 45000 });
    assert((await p.getByText("Sync to check", { exact: true }).count()) > 0);
    assert(
      responses.some((n) => n === 200),
      "No successful browser RPC reads",
    );
    console.log("PASS browser keystore check and unsynced balance", responses);
    if (treeCheck) {
      for (
        let i = 0;
        i < 75 &&
        ![vault, keystore].every(
          (a) => verified.has(a.toLowerCase()) && tails.has(a.toLowerCase()),
        );
        i++
      )
        await new Promise((r) => setTimeout(r, 200));
      for (const address of [vault, keystore]) {
        assert(
          verified.has(address.toLowerCase()),
          "missing verified root " + address,
        );
        assert(
          tails.has(address.toLowerCase()),
          "missing bounded log tail " + address,
        );
      }
      console.log(
        "PASS indexed pool and keystore, roots recognized by both contracts and bounded SDK tail reads",
      );
    }
    if (estimateCheck) {
      await p.getByText("0 USDT", { exact: true }).first().waitFor();
      await click("Register wallet");
      await p
        .locator("dialog")
        .getByText(/Estimated gas.*[0-9]+\.[0-9]+ BNB/)
        .waitFor({ timeout: 30000 });
      await click("Close");
      console.log(
        "PASS public balances and numeric registration estimate, closed before confirmation",
      );
    }
    if (checkBackup) assert(primaryCalls > 0 && backupCalls > 0);
    await checkEarn(p, signer.address, { touch, sync });
    assert.deepEqual(blocked, []);
    assert.deepEqual(errors, []);
    // This disposable browser profile can only sign the derivation message.
    // The schedule stays in the encrypted browser book. No invoice is issued.
    await click("Customers");
    await p.getByLabel("Name or alias").fill("Example client");
    await click("Save customer");
    await p
      .locator("summary")
      .filter({ hasText: "Set up recurring invoice" })
      .click();
    await p.getByLabel("Recurring title").fill("Weekly services");
    await p.getByLabel("Recurring price (USDT)").fill("25");
    await p.getByLabel("Frequency").selectOption("Weekly");
    await click("Save schedule");
    await click("Pause");
    await click("Resume");
    await click("Review due invoice");
    assert.equal(
      await p.getByLabel("Payment for").inputValue(),
      "Weekly services",
    );
    assert.equal(Number(await p.getByLabel("Amount (USDT)").inputValue()), 25);
    await click("Close");
    await click("Lock & exit");
    await p.reload();
    await click("Connect browser wallet");
    await click("Customers");
    await p.getByRole("button", { name: "Review due invoice" }).waitFor();
    assert(
      !(await p.evaluate(() =>
        JSON.stringify(localStorage).includes("Weekly services"),
      )),
    );
    console.log(
      "PASS recurring invoice creation, pause/resume, draft and encrypted persistence",
    );
    await click("Lock & exit");
    assert.equal(
      await p.evaluate(
        (address) =>
          Object.keys(localStorage).some((k) =>
            k.toLowerCase().includes(address),
          ),
        signer.address.toLowerCase(),
      ),
      false,
    );
  } else {
    if (process.env.VITE_LIVE_ONLY === "1") await click("Deposit");
    await p.getByPlaceholder("0.00").fill("0.02");
    await click("Review deposit");
    await p.locator("dialog, .error").first().waitFor({ timeout: 85000 });
    if (await p.locator(".error").count())
      throw Error(await p.locator(".error").innerText());
    console.log("SDK proof prepared, stopping before broadcast.");
    await click("Close");
    await click("Request");
    await p.getByPlaceholder("0.00").fill("0.02");
    await click("Create private payment request");
    await p
      .getByLabel("Order backup password")
      .fill("One-time test password 902");
    const backup = p.waitForEvent("download", { timeout: 90000 });
    await click("Back up & share");
    assert.match((await backup).suggestedFilename(), /mintshade-sealed/);
    await p.waitForFunction(
      () =>
        document.querySelector(".sale .copy") ||
        document.querySelector(".error"),
    );
    if (await p.locator(".error").count())
      throw Error(await p.locator(".error").innerText());
    const link = await p.locator(".copy input").last().inputValue();
    const request = JSON.parse(
      Buffer.from(link.split("#pay/")[1].split("?")[0], "base64url").toString(),
    );
    assert.equal(BigInt(request.amount), 20000000000000000n);
    assert.deepEqual(Object.keys(request).sort(), [
      "amount",
      "expiresAt",
      "noteAddressHashes",
      "paymentId",
      "paymentPubKey",
      "tag",
      "tokenId",
    ]);
    assert.ok(BigInt(request.expiresAt) > BigInt(Date.now()));
    console.log("Request matched, no recovery keys in link");
    assert(primaryCalls > 0 && backupCalls > 0);
    await click("Lock & exit");
    const addressVisible = await p.evaluate(
      (address) =>
        Object.keys(localStorage).some(
          (key) =>
            key.startsWith("mintshade.signer:") ||
            key.toLowerCase().includes(address),
        ),
      signer.address.toLowerCase(),
    );
    assert.equal(
      addressVisible,
      false,
      "Wallet address exposed in storage key",
    );
    console.log("PASS RPC 403 recovery and wallet storage key privacy");
    if (process.env.VITE_LIVE_ONLY !== "1") {
      await click("Connect wallet");
      await click("Continue to live wallet");
    }
    await click("Connect browser wallet");
    await click("Orders");
    await p.waitForFunction(
      () =>
        document.querySelector(".sale .copy") ||
        document.querySelector(".error"),
    );
    assert.equal(await p.locator(".copy input").last().inputValue(), link);
    console.log("Encrypted request recovered");
  }
} finally {
  await browser.close();
}
