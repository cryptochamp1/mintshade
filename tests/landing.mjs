// Public routes only. No wallet connection, login, order writes or transactions.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const origin = new URL(process.env.BASE_URL || "http://127.0.0.1:3000").origin;
const apk = "Mintshade-0.2.1-Android-test.apk";
const checksum = (
  await readFile("public/downloads/" + apk + ".sha256", "utf8")
).split(" ")[0];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
try {
  const desktop = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
  });
  desktop.setDefaultTimeout(60000);
  desktop.on("pageerror", (e) => errors.push(e.message));
  const walletLoads = [];
  desktop.on("request", (r) => {
    const url = new URL(r.url());
    if (
      url.origin !== origin ||
      url.pathname.startsWith("/api/") ||
      /\/Live-.*\.js/.test(url.pathname)
    )
      walletLoads.push(url.pathname);
  });
  await desktop.goto(origin);
  await desktop
    .getByRole("heading", { name: /Private payments,\s*made simple/i })
    .waitFor();
  await desktop.getByRole("link", { name: "How it works" }).click();
  await desktop.getByRole("button", { name: "Pay an invoice" }).click();
  await desktop.getByText("Check the invoice", { exact: true }).waitFor();
  assert.equal(new URL(desktop.url()).hash, "#how-it-works");
  await desktop.locator("summary").first().click();
  assert(await desktop.locator("details[open]").count());
  await desktop.getByRole("button", { name: "Download app" }).click();
  const dialog = desktop.getByRole("dialog");
  await dialog.waitFor();
  const getDownload = async (name) => {
    const job = desktop.waitForEvent("download", { timeout: 120000 });
    await dialog.getByRole("link", { name }).click();
    const d = await job;
    assert.equal(await d.failure(), null);
    return readFile(await d.path());
  };
  if (!process.env.SKIP_APK) {
    const binary = await getDownload("Download APK");
    assert.equal(createHash("sha256").update(binary).digest("hex"), checksum);
    assert((await getDownload(/checksum/)).toString().startsWith(checksum));
    console.log("PASS downloaded APK + checksum match signed test build");
  }
  await dialog.getByRole("button", { name: "iOS" }).click();
  assert.equal(
    await dialog
      .getByRole("link", { name: "Open web app" })
      .getAttribute("href"),
    "#app",
  );
  await desktop.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(walletLoads, []);
  console.log(
    "PASS public homepage, navigation, FAQ, install dialog and no wallet or third-party requests",
  );
  for (const width of [320, 360, 390, 430, 640, 768, 1024, 1280, 1440, 1920]) {
    await desktop.setViewportSize({ width, height: 844 });
    assert(
      await desktop.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "Overflow at " + width,
    );
    if (width < 760)
      assert(
        await desktop.getByRole("button", { name: "Open menu" }).isVisible(),
      );
  }
  await desktop
    .locator("header")
    .getByRole("link", { name: "Launch app" })
    .click();
  await desktop.getByText("Connect browser wallet", { exact: true }).waitFor();
  assert.equal(new URL(desktop.url()).hash, "#app");
  assert.equal(await desktop.locator(".ms-home").count(), 0);
  await desktop.goBack();
  await desktop.locator(".ms-hero").waitFor();
  await desktop.close();
  console.log("PASS 10 widths, launch to wallet and browser back");
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1",
    isMobile: true,
    hasTouch: true,
  });
  mobile.setDefaultTimeout(60000);
  mobile.on("pageerror", (e) => errors.push(e.message));
  await mobile.goto(origin + "/#mobile");
  await mobile.getByText("Add to Home Screen", { exact: true }).waitFor();
  await mobile.getByRole("button", { name: "Close", exact: true }).click();
  await mobile.getByRole("button", { name: "Open menu" }).click();
  await mobile
    .getByRole("navigation")
    .getByText("Privacy", { exact: true })
    .click();
  await mobile.getByRole("navigation").waitFor({ state: "hidden" });
  assert.equal(new URL(mobile.url()).hash, "#privacy");
  await mobile.getByRole("button", { name: "iOS web app" }).click();
  await mobile.getByRole("link", { name: "Open web app" }).click();
  await mobile.getByText("Connect browser wallet", { exact: true }).waitFor();
  const manifest = await mobile
    .locator('link[rel="manifest"]')
    .evaluate(async (link) => {
      const response = await fetch(link.href);
      if (!response.ok) throw Error("Unable to load the install manifest");
      return response.json();
    });
  assert.equal(new URL(manifest.start_url, origin).hash, "#app");
  await mobile.addInitScript(() =>
    Object.defineProperty(navigator, "standalone", { value: true }),
  );
  await mobile.goto(origin + "/index.html");
  await mobile.getByText("Connect browser wallet", { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS iOS web install guide, menu, app launch and standalone bypass",
  );
} finally {
  await browser.close();
}
