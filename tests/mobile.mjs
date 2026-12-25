import { chromium } from "playwright";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
try {
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  phone.on("pageerror", (error) => console.error(error.message));
  await phone.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "app.mintshade.local") return route.abort();
    return route.fulfill({ path: resolve("dist", "." + url.pathname) });
  });
  await phone.goto("https://app.mintshade.local/index.html");
  await phone.waitForTimeout(1850);
  const click = (s) =>
    phone
      .getByRole("button", { name: s, exact: true })
      .last()
      .click({ timeout: 8000 });
  await click("Store");
  await click("View store");
  await click("Preview checkout");
  await phone
    .getByText("Landscape collection", { exact: true })
    .first()
    .click();
  await phone.getByText(/Simulate payment/).click();
  await phone.getByText("Demo payment complete").waitFor();
  await click("Back to dashboard");
  await click("Orders");
  await phone.getByText("Awaiting delivery").waitFor();
  await click("Wallet");
  await click("Verify sample proof");
  const outcome = await phone
    .getByText(/Verified locally|Proof could not be verified/)
    .innerText({ timeout: 90000 });
  console.log(outcome);
  assert.match(outcome, /Verified locally/);
  console.log("PASS: mobile offline store and local SDK verification");
} finally {
  await browser.close();
}
