import { usePg, web } from "./pg-harness.mjs";
// Local, isolated fixtures. No wallet, credentials or payment service required.
import { chromium } from "playwright";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { teamApi } from "../server/business.mjs";

const { outputFiles } = await build({
  stdin: {
    loader: "tsx",
    resolveDir: process.cwd(),
    contents: `
      import {createRoot} from "react-dom/client";
      import {useState} from "react";
      import "./src/style.css";
      import {Copilot,PrivacyCenter,DraftAssistant,PrivacyCheck} from "./src/Copilot";
      import {Team} from "./src/Team";
      function Test() {
        const [ws,save] = useState("");
        const [mask,maskBalances]=useState(false);
        const [title,name]=useState("Confidential design for Maya");
        const ctx={balances:{USDT:200,BNB:10,ppUSDT:12},orders:[{time:Date.now(),status:"Verified",price:80}],hide:mask};
        if(location.pathname==="/live") Object.assign(ctx,{live:true,shareWei:"12000000000000000001"});
        const draft=(d)=>window.draft=d;
        const props={onNavigate:(p)=>window.next=p,onInvoice:draft,onProduct:draft,context:ctx,onToggleMask:()=>maskBalances(v=>!v)};
        switch(location.pathname){
          case "/privacy": return <PrivacyCenter {...props}/>;
          case "/editor": return <form onSubmit={e=>{e.preventDefault(); window.submitted=true}}>
             <DraftAssistant onApply={draft}/>
             <PrivacyCheck title={title} onChange={name}/>
             <output>{title}</output>
          </form>;
          case "/owner": return <Team workspace={ws} save={async k=>save(k)} events={[{id:"local-order",status:"Submitted",time:Date.now()}]} onDraft={draft}/>;
          case "/delegate": return <Team/>;
          default: return <Copilot {...props}/>;
        }
      }
      createRoot(document.getElementById("app")).render(<Test/>);
    `,
  },
  jsx: "automatic",
  bundle: true,
  write: false,
  platform: "browser",
  external: ["/shore.webp", "/mint-lake.webp"],
  define: { "process.env.NODE_ENV": '"production"' },
  outdir: "virtual",
});
const dir = mkdtempSync(join(tmpdir(), "ms-assist-"));
const service = usePg ? null : teamApi(dir);
const http = createServer((req, res) => {
  if (req.url.startsWith("/api/business/")) {
    if (usePg) return web(req, res);
    req.url = req.url.slice("/api/business".length);
    return service(req, res);
  }
  for (const [ext, mime] of [
    ["js", "text/javascript"],
    ["css", "text/css"],
  ]) {
    if (req.url === "/ui." + ext) {
      res.setHeader("Content-Type", mime);
      return res.end(outputFiles.find((f) => f.path.endsWith("." + ext)).text);
    }
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(
    '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/ui.css"><div id="app" style="padding:18px"></div><script src="/ui.js"></script>',
  );
});
await new Promise((resolve) => http.listen(0, "127.0.0.1", resolve));
const origin = "http://127.0.0.1:" + http.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      process.env.CHROMIUM_PATH ||
      (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--no-sandbox"],
  });
  const errors = [],
    requests = [];
  const context = await browser.newContext();
  await context.route("**/*", async (r) => {
    const req = r.request(),
      url = new URL(req.url());
    if (url.origin !== origin) {
      errors.push(url.origin);
      return r.abort();
    }
    if (url.pathname.startsWith("/api/"))
      requests.push([url.pathname, req.postData(), req.headers().referer]);
    return r.continue();
  });
  const open = async (path, width = 390) => {
    const tab = await context.newPage();
    tab.on("pageerror", (e) => errors.push(e.message));
    tab.setDefaultTimeout(45000);
    await tab.setViewportSize({ width, height: 844 });
    await tab.goto(origin + path);
    return tab;
  };
  const fits = async (p) =>
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      p.url(),
    );
  const button = (p, name) => p.getByRole("button", { name, exact: true });
  const click = (p, name) => button(p, name).click();
  const copy = async (p) => p.evaluate(() => window.draft);
  const page = await open("/copilot");
  await page.getByLabel("Billing instructions").fill("merchant@example.test");
  assert(await button(page, "Prepare draft").isDisabled());
  await click(page, "Clear text");
  await click(page, "Try example");
  await click(page, "Prepare draft");
  await fits(page);
  await click(page, "Review invoice");
  assert.deepEqual(await copy(page), {
    title: "Monthly retainer",
    delivery: "Manual",
    price: 800,
    privateNote: "Project Fern.",
  });
  await click(page, "Store writer");
  await page.getByLabel("Public product name").fill("Studio kit");
  await page.getByLabel("Language").selectOption("Türkçe");
  await click(page, "Review product");
  assert.match((await copy(page)).desc, /Studio kit/);
  assert.match((await copy(page)).desc, /sipariş/i);
  await fits(page);
  await click(page, "Ask business");
  await click(page, "Revenue in the last 30 days");
  await page.getByText("80.00 USDT", { exact: true }).waitFor();
  await click(page, "Treasury");
  await page.getByLabel("Reserve (USDT)").fill("65");
  await page.getByLabel("Planned bills (USDT)").fill("25");
  await page.getByText("110.00 USDT", { exact: true }).waitFor();
  await click(page, "Help");
  await click(page, "Quote expired");
  await page.getByText("Request a fresh quote", { exact: true }).waitFor();
  await fits(page);
  await page.setViewportSize({ width: 1200, height: 860 });
  await fits(page);
  await page.goto(origin + "/live");
  await page
    .getByLabel("Billing instructions")
    .fill("Create an invoice for 25 USDT for logo design.");
  await click(page, "Prepare draft");
  await click(page, "Review invoice");
  assert.deepEqual(await copy(page), {
    title: "Logo design",
    price: 25,
    delivery: "Manual",
  });
  await click(page, "Ask business");
  await page.getByLabel("Your question").fill("Is my wallet backed up?");
  await click(page, "Ask Copilot");
  await page
    .getByText("Backup not verified this session", { exact: true })
    .waitFor();
  await click(page, "Open Recovery");
  assert.equal(await page.evaluate(() => window.next), "Recovery");
  await click(page, "Wallet balances");
  await page.getByText("Shielded balances", { exact: true }).waitFor();
  await click(page, "Treasury");
  await page.getByLabel("Reserve (ppUSDT)").fill("5.3");
  await page.getByLabel("Planned spending (ppUSDT)").fill("1.2");
  await page
    .getByText("5.500000000000000001 ppUSDT", { exact: true })
    .waitFor();
  await click(page, "Open Treasury");
  assert.equal(await page.evaluate(() => window.next), "Treasury");
  await page.goto(origin + "/privacy");
  await click(page, "Private transfer");
  await page.getByText(/in-pool relayed transfer/).waitFor();
  await click(page, "Hide balances");
  await button(page, "Show balances").waitFor();
  await page.goto(origin + "/editor");
  await page.getByText("Draft from a message").click();
  await click(page, "Try example");
  await click(page, "Prepare draft");
  await click(page, "Apply to invoice");
  await click(page, "Use “Design services”");
  assert.equal(await page.locator("output").innerText(), "Design services");
  assert.equal(await page.evaluate(() => window.submitted), undefined);
  assert.equal(requests.length, 0);

  const owner = await open("/owner");
  await click(owner, "Create team workspace");
  await owner.getByLabel("New key role").selectOption("operator");
  await click(owner, "Issue key");
  const key = await owner.getByLabel("New team key").inputValue();
  assert.match(key, /^ms_team_[a-f0-9]{64}$/);
  await fits(owner);
  await click(owner, "Hide key");
  await click(owner, "Publish snapshot");
  await click(owner, "Confirm Publish snapshot");
  await owner.getByText("Team snapshot updated.").waitFor();
  assert.equal(
    await owner.getByLabel("Team API URL").inputValue(),
    origin + "/api/business/",
  );
  const delegate = await open("/delegate");
  await delegate.getByLabel("Team access key").fill(key);
  await click(delegate, "Open team console");
  await delegate.getByText("Submitted", { exact: true }).waitFor();
  await delegate.getByLabel("Proposed USDT amount").fill("78.90");
  await click(delegate, "Submit draft for review");
  await delegate.getByText(/Sent draft/).waitFor();
  await fits(delegate);
  await click(owner, "Refresh");
  await click(owner, "Review in editor");
  await owner.waitForFunction(() => window.draft?.price === 78.9);
  await click(owner, "Revoke");
  await click(owner, "Confirm revoke");
  await owner.getByText("Revoked", { exact: true }).waitFor();
  await click(delegate, "Refresh");
  await delegate.getByText("Access key was rejected.").waitFor();
  assert(!JSON.stringify(requests).includes("local-order"));
  assert(
    requests.every(
      ([path, , referrer]) => path === "/api/business/" && !referrer,
    ),
  );
  assert.deepEqual(errors, []);
  console.log(
    "Copilot, privacy controls, editor, two-session team access and revocation passed.",
  );
} finally {
  await browser?.close();
  http.close();
  service?.close();
  rmSync(dir, { recursive: true, force: true });
}
