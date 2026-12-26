import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const base = process.env.BASE_URL || "http://localhost:3000";
const p = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.setDefaultTimeout(60000);
const click = (s, page = p) =>
  page.getByRole("button", { name: s, exact: true }).first().click();
const appear = (s) => p.getByText(s, { exact: true }).first().waitFor();
try {
  await p.goto(base + "/#demo");
  await appear("Total balance");
  await click("Send");
  await p.getByPlaceholder("Wallet address or email").fill("jay@example.org");
  await p.getByLabel("Amount", { exact: true }).fill("25");
  await click("Review send");
  await click("Confirm demo transaction");
  await appear("$24,680.42");
  await p.reload();
  await appear("$24,680.42");
  await click("Hide balance");
  await click("Show balance");
  await click("Store");
  await click("New product");
  await p.getByLabel("Product name").fill("Digital photo");
  await p.getByLabel("Amount (USDT)").fill("39.5");
  await p.locator("dialog select").selectOption("File");
  await p
    .locator("input[type=file]")
    .last()
    .setInputFiles({
      name: "test.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("Test delivery"),
    });
  await click("Publish product");
  await appear("Digital photo");
  await click("Share");
  const href = await p.locator("dialog a").getAttribute("href");
  const customer = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  customer.setDefaultTimeout(60000);
  await customer.goto(href);
  await customer.getByText(/Simulate payment/).click();
  await customer.getByText("Demo payment complete").waitFor();
  assert(
    (await customer.getByText("Download file").getAttribute("href")).includes(
      "VGVzdCBkZWxpdmVyeQ==",
    ),
  );
  await click("Close");
  await p.reload();
  await click("Store");
  await click("Orders");
  await appear("Delivered");
  await click("Refund");
  await click("Confirm");
  await appear("Refunded");
  await click("Payments");
  await click("New invoice");
  await p.getByLabel("Customer").fill("Sun Studio");
  await p.getByLabel("Due date").fill("2027-03-02");
  await p.getByLabel("Payment for").fill("Illustration");
  await p.getByLabel("Amount (USDT)").fill("20");
  await click("Create invoice");
  await appear("Illustration");
  await click("Payroll");
  await click("Review payroll");
  await click("Confirm demo payroll");
  await appear("Demo payroll completed");
  await click("Swap");
  await p.getByLabel("Amount", { exact: true }).fill("1");
  await click("Review swap");
  await click("Confirm demo transaction");
  await appear("Demo swap completed");
  await click("Earn");
  await click("Deposit");
  await p.getByLabel("Amount", { exact: true }).fill("100");
  await click("Review deposit USDT");
  await click("Confirm demo transaction");
  await click("Activity");
  await p.getByPlaceholder("Search transactions").fill("Illustration");
  await appear("No activity matches your filters.");
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  phone.setDefaultTimeout(60000);
  await phone.goto(base + "/#demo");
  await phone.waitForTimeout(2100);
  if (process.env.SHOTS)
    await phone.screenshot({ path: process.env.SHOTS + "/phone.png" });
  for (const page of [
    "Overview",
    "Business",
    "Privacy Center",
    "Copilot",
    "Store",
    "Payments",
    "Swap",
    "Earn",
    "Payroll",
    "Activity",
    "Wallet",
  ]) {
    if (
      [
        "Business",
        "Privacy Center",
        "Copilot",
        "Payments",
        "Swap",
        "Earn",
        "Payroll",
      ].includes(page)
    ) {
      await click("More", phone);
      await phone
        .locator("aside.open")
        .getByText(page, { exact: true })
        .click();
    } else await phone.locator(".bottombar").getByText(page).click();
    await phone
      .getByRole("heading", { name: page, exact: true })
      .first()
      .waitFor();
    if (
      process.env.SHOTS &&
      ["Business", "Privacy Center", "Copilot"].includes(page)
    )
      await phone.screenshot({
        path: process.env.SHOTS + "/app-" + page.replace(" ", "-") + ".png",
        fullPage: true,
      });
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      page + " horizontal overflow",
    );
  }
  await click("Copilot");
  await click("Try example");
  await click("Prepare draft");
  if (process.env.SHOTS)
    await p.screenshot({
      path: process.env.SHOTS + "/app-copilot.png",
      fullPage: true,
    });
  await click("Review invoice");
  assert.equal(
    await p.getByLabel("Payment for").inputValue(),
    "Monthly retainer",
  );
  assert.equal(await p.getByLabel("Amount (USDT)").inputValue(), "800");
  assert.equal(
    await p.getByLabel("Private merchant note").inputValue(),
    "Project Fern.",
  );
  await click("Continue to live wallet");
  await appear("Private invoice");
  const leaked = await p.evaluate(() =>
    JSON.stringify(localStorage).includes("Project Fern"),
  );
  assert.equal(leaked, false);
  await p.goto(base + "/#business");
  await appear("Connect browser wallet");
  await p.goto(base + "/#team");
  await appear("Exit console");
  await click("Exit console");
  await appear("Total balance");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: dashboard, send, persistence, store, separate customer, file delivery, refund, invoices, payroll, swap, yield, filters, eleven phone screens, Copilot invoice handoff, direct links",
  );
} finally {
  await browser.close();
}
