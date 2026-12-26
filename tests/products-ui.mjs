// Browser layout checks. Only a new, unfunded, in-memory signer is allowed
// to derive application secrets. Block every transaction and commerce write.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { defaultRpc, backupRpc } from "../src/bscRpc.mjs";
import { application } from "../server/start.mjs";
import { labels } from "../src/products.ts";
const server = process.argv.includes("--live") ? null : application();
if (server) await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = server
  ? "http://127.0.0.1:" + server.address().port
  : "https://mintshade.vercel.app";
const signer = privateKeyToAccount(generatePrivateKey());
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const p = await browser.newPage({
  viewport: { width: 1440, height: 980 },
  serviceWorkers: "block",
});
const blocked = [];
try {
  p.on("pageerror", (e) => blocked.push(e.message));
  p.setDefaultTimeout(55000);
  await p.exposeFunction("wallet", async ({ method, params }) => {
    if (["eth_accounts", "eth_requestAccounts"].includes(method))
      return [signer.address];
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_signTypedData_v4") {
      const prompt = JSON.parse(params[1]);
      assert.equal(prompt.primaryType, "SecretDerivation");
      return signer.signTypedData(prompt);
    }
    blocked.push(method);
    throw Error("No wallet transactions allowed");
  });
  await p.addInitScript(() => {
    window.ethereum = { request: window.wallet };
    sessionStorage.setItem("seen", "1");
  });
  await p.route("**/*", (route) => {
    const r = route.request(),
      url = new URL(r.url());
    if (
      r.method() === "GET" &&
      [origin, "https://api-v2.0xbow.io"].includes(url.origin)
    )
      return route.continue();
    if (
      [defaultRpc, backupRpc].includes(url.origin) &&
      (r.method() === "OPTIONS" ||
        [
          "eth_chainId",
          "eth_getCode",
          "eth_getBalance",
          "eth_getLogs",
          "eth_call",
          "eth_blockNumber",
          "eth_getBlockByNumber",
        ].includes(r.postDataJSON().method))
    )
      return route.continue();
    blocked.push(r.method() + " " + url.origin);
    return route.abort();
  });
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const fit = async () =>
    assert(
      await p.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll("dialog[open],.kind-grid,.product-form"),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
      ),
      "Unexpected horizontal overflow",
    );
  await p.goto(origin + "/#app");
  await click("Connect browser wallet");
  await click("Products");
  await p.locator(".catalog .kind-grid").waitFor();
  for (const width of [1440, 390, 320, 768]) {
    await p.setViewportSize({ width, height: width === 1440 ? 980 : 844 });
    await p.mouse.move(0, 0);
    await p.evaluate(() => window.scrollTo(0, 0));
    await fit();
    if (process.env.SHOTS)
      await p.screenshot({
        path: process.env.SHOTS + "/store-" + width + ".png",
        fullPage: true,
      });
    for (const type of Object.keys(labels)) {
      await p.locator(".catalog [data-kind=" + type + "]").click();
      await p.getByLabel("Merchant name").fill("Example studio");
      await p.getByLabel("Product name").fill("Studio " + type);
      await p.locator("dialog input[type=number]").first().fill("2.50");
      if (type === "access")
        await p
          .getByLabel("Private access link")
          .fill("https://example.org/course");
      if (type === "license")
        await p.getByLabel("License keys").fill("key-one\nkey-two");
      if (type === "digital") {
        const file = p.locator("dialog input[type=file]");
        await file.setInputFiles({
          name: "invalid.exe",
          mimeType: "application/octet-stream",
          buffer: Buffer.from([1]),
        });
        await p.getByRole("alert").filter({ hasText: "Unsupported" }).waitFor();
        await file.setInputFiles({
          name: "merchant-kit.zip",
          mimeType: "application/zip",
          buffer: Buffer.from([1]),
        });
      }
      await fit();
      if (process.env.SHOTS && type === "digital")
        await p.screenshot({
          path: process.env.SHOTS + "/download-" + width + ".png",
        });
      await click("Close");
    }
    console.log("PASS six editors", width);
  }
  await p.setViewportSize({ width: 1440, height: 980 });
  await p.locator(".catalog [data-kind=license]").click();
  await p.getByLabel("Merchant name").fill("Test");
  await p.getByLabel("Product name").fill("Sample licence");
  await p.getByLabel("Amount (USDT)").fill("2.50");
  await p.getByLabel("License keys").fill("repeat\nrepeat");
  await click("Review checkout");
  await p.getByText(/unique keys/).waitFor();
  await p.getByLabel("License keys").fill("unique-1\nunique-2");
  await click("Review checkout");
  await p.getByText("Get live quote").waitFor();
  assert(!(await p.locator("body").innerText()).includes("unique-1"));
  assert.deepEqual(blocked, []);
  console.log(
    "PASS duplicate protection & checkout review without revealing keys",
  );
} catch (e) {
  console.error(blocked, (await p.locator("body").innerText()).slice(-480));
  throw e;
} finally {
  await browser.close();
  server?.close();
}
