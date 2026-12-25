// Exercise the built Vite loader with missing JavaScript, not just synthetic events.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const base = process.env.BASE_URL || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  for (const persistent of [false, true]) {
    const p = await browser.newPage();
    let loads = 0;
    const hash = "#pay/invalid-test-fragment";
    p.on("request", (request) => {
      if (request.isNavigationRequest() && request.frame() === p.mainFrame())
        loads++;
    });
    await p.route(/\/assets\/Live-[^/]+\.js$/, (route) => {
      // Vite can fetch the same chunk for modulepreload and again for import.
      if (loads <= (persistent ? 2 : 1))
        return route.fulfill({ status: 404, body: "missing" });
      return route.continue();
    });
    await p.goto(base + "/" + hash);
    if (persistent) {
      const retry = p.getByRole("button", { name: "Reload page" });
      await retry.waitFor();
      assert.equal(loads, 2);
      await retry.click();
    }
    await p.getByText(/Invalid payment link/).waitFor();
    assert.equal(loads, persistent ? 3 : 2);
    assert.equal(new URL(p.url()).hash, hash);
    assert.equal(
      await p.evaluate(() => sessionStorage.getItem("mintshade.retry.wallet")),
      null,
    );
    console.log(
      "PASS",
      persistent
        ? "persistent failure stops until manual retry"
        : "single retry",
      "with checkout fragment preserved",
    );
    await p.close();
  }
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const missing = await page.goto(base + "/unknown/qa-page");
  assert.equal(missing.status(), 404);
  await page
    .getByRole("heading", { name: "Page not found" })
    .waitFor({ timeout: 5000 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.getByRole("link", { name: /Back to Mintshade/ }).click();
  assert.equal(new URL(page.url()).pathname, "/");
  assert.equal(
    (await page.request.get(base + "/assets/missing-test.js")).status(),
    404,
  );
  console.log("PASS branded 404, return link and missing asset status");
} finally {
  await browser.close();
}
