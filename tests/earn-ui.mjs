import assert from "node:assert/strict";

// Only used with the isolated, derivation-only test wallet in wallet.mjs.
export async function checkEarn(page, address, { touch, sync }) {
  const nav = page.getByRole("navigation", { name: "Wallet actions" });
  const button = (name) =>
    page.getByRole("button", { name, exact: true }).first();
  const action = (name) =>
    nav.getByRole("button", { name, exact: true }).click();
  const field = (asset) =>
    page.getByLabel("Amount · " + asset, { exact: true });
  const ready = async () => {
    await page.getByText(/^Rate at /).waitFor({ timeout: 30000 });
    assert.match(
      await page.locator(".earn-quote .earn-row b").nth(1).innerText(),
      /^\d+(\.\d+)?$/,
    );
  };
  const layout = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const bad = await page.evaluate(() => {
      const clipped = [
        ...document.querySelectorAll(
          ".earn-body button,.earn-body input,.earn-body textarea,.earn-body label,.earn-amount b,.earn-body summary,.earn-hero strong",
        ),
      ].filter((el) => {
        const box = el.getBoundingClientRect();
        return (
          box.width &&
          (box.left < -1 ||
            box.right > innerWidth + 1 ||
            el.scrollWidth > el.clientWidth + 1 ||
            (el.tagName === "TEXTAREA" &&
              el.scrollHeight > el.clientHeight + 1) ||
            (el.matches(".earn-amount b") && box.height > 30))
        );
      });
      return [
        document.documentElement.scrollWidth - innerWidth,
        ...clipped.map((el) => el.className || el.tagName),
      ];
    });
    assert.deepEqual(
      bad,
      [0],
      "Earn overflow at " + width + ": " + JSON.stringify(bad),
    );
  };
  const capture = async (name) => {
    if (!process.env.EARN_SHOTS) return;
    const mobile = name.endsWith("mobile");
    if (mobile && name.startsWith("redeem"))
      await page
        .locator(".earn-form")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
    else await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: process.env.EARN_SHOTS + "/" + name + ".png",
      fullPage: !mobile,
      animations: "disabled",
    });
  };
  assert.deepEqual(await nav.getByRole("button").allTextContents(), [
    "Deposit",
    "Send",
    "Request",
    "Swap",
    "Earn",
    "Withdraw",
  ]);
  await action("Earn");
  await ready();
  if (sync) {
    await button("Sync notes").click();
    await page.getByText("Notes synced", { exact: true }).waitFor();
    assert.equal(
      await page.locator(".earn-worth strong").innerText(),
      "0.00 USDT",
    );
    console.log("PASS empty account sync on Earn");
  }
  await layout(1440, 950);
  await field("USDT").fill("1");
  await page.getByText(/Increase the budget/).waitFor();
  await field("USDT").fill("55");
  await page
    .getByText(/≈ .* ppUSDT/)
    .first()
    .waitFor();
  await capture("deposit-desktop");
  for (const width of [
    1280, 1024, 941, 900, 820, 768, 701, 600, 412, 390, 360, 320,
  ])
    await layout(width, 844);
  await layout(390, 844);
  await capture("deposit-mobile");
  if (touch) await button("Redeem to USDT").tap();
  else await button("Redeem to USDT").click();
  assert.equal(await nav.locator('[aria-current="page"]').innerText(), "Earn");
  assert.equal(await field("ppUSDT").inputValue(), "");

  const recipient = page.getByLabel("Recipient on BNB Chain");
  await recipient.fill("0x0");
  await page.getByText("Enter a valid BNB Chain address.").waitFor();
  await button("My wallet").click();
  if (!sync) await field("ppUSDT").fill("25");
  else {
    await field("ppUSDT").fill("1");
    await page.getByText(/No active shares to redeem/).waitFor();
    await button("Go to Add USDT").waitFor();
    await field("ppUSDT").fill("");
  }
  assert.equal(
    (await recipient.inputValue()).toLowerCase(),
    address.toLowerCase(),
  );
  await page
    .getByText(/Your wallet, recipient and payout will be public/)
    .waitFor();
  await capture("redeem-mobile");
  for (const width of [320, 360, 390, 412, 600, 768, 820, 941, 1024, 1440])
    await layout(width, 900);
  await capture("redeem-desktop");
  await button("Hide amounts").click();
  assert.equal(await recipient.inputValue(), "");
  assert.equal(await field("ppUSDT").inputValue(), "");
  assert.equal(await page.locator(".earn-worth strong").innerText(), "••••");
  assert.equal(await button("My wallet").count(), 0);
  await button("Show amounts").click();
  await button("My wallet").click();
  await field("ppUSDT").fill("5");
  await button("Add USDT").click();
  assert.equal(await field("USDT").inputValue(), "");
  await button("Redeem to USDT").click();
  assert.equal(await recipient.inputValue(), "");
  await button("Refresh rate").click();
  await ready();
  await action("Withdraw");
  await page
    .getByRole("combobox", { name: "Asset", exact: true })
    .selectOption("ppUSDT");
  await button("Redeem to USDT").click();
  await field("ppUSDT").waitFor();
  await button("Treasury").click();
  await button("Add USDT").click();
  await field("USDT").waitFor();
  await button("Treasury").click();
  await button("Redeem to USDT").click();
  await field("ppUSDT").waitFor();
  await page.locator(".earn-info summary").click();
  await page.getByText(/Received ppUSDT already represents/).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  console.log(
    "PASS Earn and redemption, live rate refresh, masking, navigation and 320–1440px layout",
  );
}
