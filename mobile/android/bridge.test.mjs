// Exercise the shared WebView script with temporary in-memory exports.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { manifest } from "./manifest.mjs";

test("the bundled Android manifest has no public routes, HTTPS mode requires one dedicated host", () => {
  assert.doesNotMatch(
    manifest(),
    /android:autoVerify|android.intent.action.VIEW/,
  );
  const hosted = manifest("checkout.example.com");
  assert.match(hosted, /android:autoVerify="true"/);
  assert.match(
    hosted,
    /android:scheme="https" android:host="checkout.example.com" android:path="\/"/,
  );
  for (const invalid of [
    "localhost",
    "app.mintshade.local",
    "https://app.example.com",
    "app.example.com:8000",
    "example.com/",
    "user@example.com",
    "127.0.0.1",
    "app.example.com?test",
    "app.example.com#",
  ]) {
    assert.throws(() => manifest(invalid), /dedicated/);
  }
});
test("both mobile export channels preserve sealed backups, ledger files, receipts and attachments", async () => {
  const js = await readFile(
    new URL("./web/native-export.js", import.meta.url),
    "utf8",
  );
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    for (const platform of ["android", "wk"]) {
      const page = await browser.newPage();
      await page.route("https://checkout.example.com/", (route) =>
        route.fulfill({
          body: "<!doctype html><title>Checkout</title>",
          contentType: "text/html",
        }),
      );
      await page.goto("https://checkout.example.com/");
      await page.evaluate(() => {
        window.saved = [];
        window.webkit = {
          messageHandlers: {
            mintshadeExport: {
              postMessage(v) {
                window.saved.push(v);
              },
            },
          },
        };
      });
      await page.addScriptTag({
        content: js.replace("__MINTSHADE_NONCE__", platform),
      });
      if (platform === "android") {
        await page.evaluate(async () => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = (event) => window.saved.push(event.data);
          window.postMessage("android", location.origin, [port2]);
          await new Promise((r) => setTimeout(r, 100));
        });
      }
      const samples = [
        [
          "application/json",
          JSON.stringify({ format: "mintshade-2", sealed: "synthetic" }),
        ],
        ["text/csv", "date,value\r\n1,2"],
        ["text/plain", "Receipt – order: a+b"],
        ["application/pdf", "%PDF-1.4"],
      ];
      for (const [type, body] of samples) {
        await page.evaluate(
          ({ type, body }) => {
            const link = document.createElement("a");
            link.download = "file";
            if (type === "text/plain" || type === "application/pdf") {
              link.href =
                type === "text/plain"
                  ? "data:text/plain;charset=utf-8," + encodeURIComponent(body)
                  : "data:application/pdf;base64," + btoa(body);
              document.body.append(link);
              link.dispatchEvent(
                new MouseEvent("click", { bubbles: true, cancelable: true }),
              );
            } else {
              link.href = URL.createObjectURL(new Blob([body], { type }));
              link.click();
            }
          },
          { type, body },
        );
        await page.waitForFunction(() => window.saved.length > 0, null, {
          timeout: 3000,
        });
        const saved = await page.evaluate(() => window.saved.shift());
        assert.equal(
          saved,
          "data:" + type + ";base64," + Buffer.from(body).toString("base64"),
        );
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
