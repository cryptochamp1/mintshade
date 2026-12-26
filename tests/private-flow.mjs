import { createDecipheriv, createHash } from "node:crypto";
import { merchantKey, receiptsPrefix } from "../src/walletStorage.ts";
import { defaultRpc } from "../src/bscRpc.mjs";
import { usePg, web } from "./pg-harness.mjs";
// Ephemeral localhost test. The real pages, order service, SDK payment request,
// encryption, backup, note discovery and receipt parser run together. The signer,
// relay, quote and chain are fixtures. No wallet keys or network calls are needed.
import { build } from "esbuild";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import {
  PoseidonHashService,
  decodeNoteData,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  encodeAbiParameters,
  keccak256,
  toHex,
  padHex,
  zeroAddress,
  parseUnits,
} from "viem";
import { identity, profile } from "./sdk-fixture.mjs";
import { privateOrders } from "../server/private.mjs";
import { vault } from "../src/checkChain.mjs";
import { share, usdt } from "../src/paymentTerms.ts";
const hash = await PoseidonHashService.create();
const merchant = identity("0x" + "11".repeat(20)),
  buyer = identity("0x" + "22".repeat(20));

// Optional RPC reads use only the public pricing contracts and the active verifier.
// This flag cannot broadcast or supply real chain membership or a real receipt.
const verifyBNB = process.argv.includes("--verify-bnb");
const rpcURL = process.env.BSC_RPC || defaultRpc;
const quote = verifyBNB
  ? await (await import("../src/sharePricing.ts")).priceAtBlock("39", rpcURL)
  : { shares: "38.75", block: "123", validUntil: Date.now() + 600000 };
const sim = `
export * from "./paymentTerms.ts";
export async function readShareMetrics(){return {usdtPerShare:"1.006",apyPercent:1.25,block:"123",observedAt:Date.now()}}
export async function quoteInvoice(price){
  if(price!=="39.00") throw Error("Wrong amount");
  return ${JSON.stringify(quote)};
}
export async function unlock(){
  const call=(name,...args)=>window.apiSession(name,args);
  const session=new Proxy({},{get:(_,name)=>(...args)=>call(name,...args)});
  return {...await call("info"),session,check:async()=>{},publicFunds:async()=>({bnb:1000000000000000n,usdt:39000000000000000000n,blockNumber:123n}),registrationCost:async()=>({count:2,cost:1000000n,balance:99999999999n}),
    prepare:async(mode,token,amount,destination,request,commitment)=>{
      if((mode==="Earn" && amount==="39") || (mode==="Redeem" && amount==="${quote.shares}" && commitment)){
         if(destination.toLowerCase()!=="${merchant.ownerAddress.toLowerCase()}")throw Error("Unexpected conversion recipient");
         return {summary:"Merchant "+mode+" preview for "+amount,send:()=>call("conversion",mode,amount,commitment)};
      }
      if(mode==="Earn" || mode==="Redeem"){
        if(mode==="Redeem" && (amount!=="50" || token!=="ppUSDT" || destination.toLowerCase()!=="${buyer.ownerAddress.toLowerCase()}")) throw Error("Unexpected redemption parameters");
        return {summary:"Isolated "+mode+" preview for "+amount,send:()=>{throw Error("Yield broadcasts disabled")}};
      }
      if(mode==="Send")return {summary:amount+" "+token+" to "+destination,send:()=>call("payout",amount,token,destination)}
      if(mode!=="Pay"||token!=="ppUSDT"||amount!=="${quote.shares}")throw Error("Incorrect checkout");
      await call("prove",request); return {summary:amount+" ppUSDT · synthetic input, 0.025 ppUSDT test relay fee",send:()=>call("relay",request)}
    }};
}
export const checkDemoProof=()=>{};
`;
const result = await build({
  external: ["/shore.webp", "/mint-lake.webp"],
  entryPoints: ["src/main.tsx"],
  write: false,
  jsx: "automatic",
  bundle: true,
  platform: "browser",
  outdir: "build/test-ui",
  loader: { ".woff2": "empty" },
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      name: "isolated-transport",
      setup(b) {
        b.onLoad({ filter: /\/src\/pool\.ts$/ }, () => ({
          contents: sim,
          loader: "ts",
        }));
        b.onLoad({ filter: /\/src\/privy\.ts$/ }, () => ({
          contents: "export const emailLogin=()=>{}",
          loader: "ts",
        }));
      },
    },
  ],
});
const script = result.outputFiles.find((f) => f.path.endsWith(".js")).text;
const styles = result.outputFiles.find((f) => f.path.endsWith(".css")).text;
const orders = usePg
  ? null
  : privateOrders(mkdtempSync(join(tmpdir(), "mintshade-private-")));
const apiBodies = [];
const server = createServer((req, res) => {
  if (req.url.startsWith("/api/private/")) {
    if (usePg) return web(req, res);
    req.url = req.url.slice(12);
    return orders(req, res);
  }
  if (req.url.startsWith("/api/")) {
    res.setHeader("Content-Type", "application/json");
    res.end('{"orders":[]}');
    return;
  }
  if (req.url === "/client.js") {
    res.setHeader("Content-Type", "text/javascript");
    res.end(script);
    return;
  }
  if (req.url === "/ui.css") {
    res.setHeader("Content-Type", "text/css");
    res.end(styles);
    return;
  }
  if (req.url === "/shore.webp") {
    res.setHeader("Content-Type", "image/webp");
    res.end(readFileSync("public/shore.webp"));
    return;
  }
  res.setHeader("Content-Type", "text/html");
  res.end(
    '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/ui.css"><div id=root></div><script src="/client.js"></script>',
  );
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});
const errors = [];
const pages = [];
let attempts = 0,
  registrations = 0;
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const wait = (p, text) => p.getByText(text).first().waitFor();
const capture = async (p, file) => {
  if (process.env.SHOTS)
    await p.screenshot({
      path: join(process.env.SHOTS, file + ".png"),
      fullPage: true,
    });
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    file + " overflow",
  );
};
try {
  for (const [standard, file] of verifyBNB
    ? [[false, true]]
    : [
        [true, false],
        [true, true],
        [false, false],
        [false, true],
      ]) {
    const dual = standard || !file;
    const converted = [];
    let transaction;
    const publicTx = toHex(100n, { size: 32 });
    const price = parseUnits("39", 18);
    let validReceipt = false,
      prepared;
    const blockHash = toHex(77n, { size: 32 });
    const chain = {};
    const seller = profile(merchant, hash, chain);
    const decoy = await seller.session.generatePaymentRequest({
      tokenId: share,
      amount: toHex(parseUnits(quote.shares, 18)),
      slots: 1,
    });
    const payouts = [];
    function rpc(method, params) {
      if (standard) {
        if (method === "eth_call")
          return toHex(params[0].data.startsWith("0xa9059cbb") ? 1n : price, {
            size: 32,
          });
        if (method === "eth_estimateGas") return "0x12345";
        if (method === "eth_gasPrice") return "0x5";
        if (method === "eth_getBalance") return "0x100000000";
        const meta = {
          blockHash,
          blockNumber: "0x8000000",
          transactionIndex: "0x0",
          from: buyer.ownerAddress,
          to: usdt,
        };
        if (method === "eth_getTransactionByHash")
          return {
            ...meta,
            chainId: "0x38",
            hash: publicTx,
            type: "0x0",
            value: "0x0",
            nonce: "0x0",
            gas: "0x12345",
            input: transaction.data,
          };
        if (method === "eth_getTransactionReceipt")
          return {
            ...meta,
            transactionHash: publicTx,
            status: "0x1",
            gasUsed: "0x12",
            cumulativeGasUsed: "0x12",
            type: "0x0",
            logs: [
              {
                ...meta,
                transactionHash: publicTx,
                address: usdt,
                logIndex: "0x0",
                removed: false,
                topics: [
                  keccak256(toHex("Transfer(address,address,uint256)")),
                  padHex(buyer.ownerAddress),
                  padHex(merchant.ownerAddress),
                ],
                data: toHex(validReceipt ? price : price - 1n, { size: 32 }),
              },
            ],
          };
      }
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_getBlockByNumber")
        return { hash: blockHash, number: "0x8000000", transactions: [] };
      if (method === "eth_blockNumber") return "0x8000004";
      assert.equal(method, "eth_getTransactionReceipt");
      const { txHash } = chain.note;
      const topic = (s) => keccak256(toHex(s));
      const log = {
        address: vault,
        removed: false,
        transactionHash: txHash,
        blockHash,
        blockNumber: "0x8000000",
        transactionIndex: "0x0",
      };
      return {
        ...log,
        status: "0x1",
        type: "0x2",
        gasUsed: "0x10",
        cumulativeGasUsed: "0x10",
        logs: [
          {
            ...log,
            logIndex: "0x0",
            topics: [topic("Note(bytes32,bytes)"), padHex(chain.hint)],
            data: encodeAbiParameters([{ type: "bytes" }], [chain.data]),
          },
          {
            ...log,
            logIndex: "0x1",
            topics: [
              topic("Transacted(uint256[],uint256[],address,uint256,address)"),
              padHex(share),
              padHex(zeroAddress),
            ],
            data: encodeAbiParameters(
              [
                { type: "uint256[]" },
                { type: "uint256[]" },
                { type: "uint256" },
              ],
              [
                validReceipt
                  ? chain.transfer.outputCommitments.map(BigInt)
                  : [1n],
                chain.transfer.nullifierHashes.map(BigInt),
                0n,
              ],
            ),
          },
        ],
      };
    }
    async function page(isBuyer) {
      const p = await browser.newPage({
        viewport: isBuyer
          ? { width: 390, height: 844 }
          : { width: 1280, height: 920 },
      });
      pages.push(p);
      p.setDefaultTimeout(60000);
      p.on("pageerror", (e) => errors.push(e.message));
      p.on("request", (r) => {
        if (r.url().includes("/api/")) apiBodies.push(r.postData() || "");
      });
      await p.route("**/*", async (r) => {
        if (
          r
            .request()
            .url()
            .startsWith(url + "/")
        )
          return r.continue();
        if (!r.request().url().startsWith(defaultRpc)) return r.abort();
        const { id, method, params } = r.request().postDataJSON();
        return r.fulfill({
          json: { jsonrpc: "2.0", id, result: rpc(method, params) },
        });
      });
      await p.exposeFunction("fixtureWallet", ({ method, params }) => {
        if (method === "eth_chainId") return "0x38";
        if (method === "eth_accounts" || method === "eth_requestAccounts")
          return [buyer.ownerAddress];
        assert(isBuyer && standard);
        assert.equal(method, "eth_sendTransaction");
        assert(!transaction);
        transaction = params[0];
        assert.equal(transaction.to.toLowerCase(), usdt.toLowerCase());
        assert.equal(transaction.data.length, 202);
        return publicTx;
      });
      await p.addInitScript(() => {
        window.ethereum = { request: window.fixtureWallet };
        sessionStorage.setItem("seen", "1");
      });
      let registered = !isBuyer;
      await p.exposeFunction("apiSession", async (name, args) => {
        if (name === "conversion") {
          assert(!isBuyer);
          converted.push(args);
          return toHex(99n, { size: 32 });
        }
        if (name === "info") {
          const { ownerAddress, orderKey } = isBuyer ? buyer : merchant;
          return { ownerAddress, orderKey };
        }
        if (name === "prepareRegisterKeystore")
          return { alreadyRegistered: registered };
        if (name === "registerKeystore") {
          registrations++;
          registered = true;
          return [{ status: true, txHash: toHex(22n, { size: 32 }) }];
        }
        if (name === "exportAccount" && isBuyer)
          return {
            notes: [
              {
                status: "ACTIVE",
                tokenId: share,
                commitment: "0x03",
                isOwned: true,
                value: toHex(parseUnits("50", 18)),
              },
            ],
          };
        if (name === "payout") {
          assert(!isBuyer);
          payouts.push(args);
          return toHex(77n + BigInt(payouts.length), { size: 32 });
        }
        if (name === "prove") {
          assert.equal(isBuyer, true);
          const { provePayment } = await import("./transfer-proof.mjs");
          prepared = await provePayment(args[0], buyer.ownerAddress, true);
          if (verifyBNB) {
            const { checkTransfer } = await import("../src/checkTransfer.mjs");
            const record = await checkTransfer(prepared.formattedProof, rpcURL);
            console.log(
              JSON.stringify({
                priceUSDT: "39.00",
                quotedShares: quote.shares,
                quoteBlock: quote.block,
                ...record,
                relay: "simulated",
                receipt: "simulated",
              }),
            );
          }
          return;
        }
        if (name === "relay") {
          assert.equal(isBuyer, true);
          attempts++;
          const { notesData, executeOptions, leaves, blockTimestamp, proof } =
            prepared;
          const recipient = executeOptions.recipientPendingNotes[0];
          const commitment = recipient.commitment;
          assert.equal(BigInt(recipient.value), parseUnits(quote.shares, 18));
          const txHash = "0x" + "ab".repeat(32),
            blockNumber = "0x8000000";
          const events = notesData.map(({ data, hint }) => ({
            ...decodeNoteData(data),
            hint,
            txHash,
            blockNumber,
          }));
          const slot = events.findIndex(
            (n) => BigInt(n.hint) === BigInt(args[0].tag),
          );
          assert.ok(slot >= 0);
          const transfer = {
            txHash,
            blockNumber,
            outputCommitments: [
              executeOptions.changePendingNotes[0].commitment,
              commitment,
            ],
            nullifierHashes: [toHex(BigInt(proof.publicSignals[0]))],
          };
          Object.assign(chain, {
            note: events[slot],
            data: notesData[slot].data,
            hint: events[slot].hint,
            commitment,
            leaves,
            transfer,
            getCurrentCursor: async () => blockNumber,
            getNoteEvents: async () => events,
            getCommitmentTimestamp: async (c) =>
              c === commitment ? blockTimestamp : "0x0",
            resolveTokenId: async (t) => t,
            getTransactedEvents: async () => [transfer],
            getDepositedEvents: async () => [],
            getRagequitEvents: async () => [],
          });
          return txHash;
        }
        if (name === "discoverNotes" && (isBuyer || standard)) return;
        if (name === "discoverNotes") {
          await seller.discovery.discoverNotes({ fromBlock: "0x0" });
          return;
        }
        assert.equal(isBuyer, false);
        return seller.session[name](...args);
      });
      return p;
    }
    const m = await page(false);
    await m.goto(url + "/#demo");
    await click(m, "New private invoice");
    const item = file ? "Private design pack" : "Private coaching";
    await m.getByLabel("Payment for").fill(item);
    await m.getByLabel("Amount (USDT)").fill("39");
    if (file) {
      await m.locator("dialog select").selectOption("File");
      await m.locator("dialog input[type=file]").setInputFiles({
        name: "guide.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("private purchase content"),
      });
    }
    await m.getByLabel("Private merchant note").fill("Canary hidden reference");
    if (file) await capture(m, "invoice-draft");
    await click(m, "Continue to live wallet");
    await click(m, "Connect browser wallet");
    if (dual) await m.getByLabel(/Let buyers pay/).check();
    if (!file) await m.locator(".pay-options button").first().click();
    await click(m, "Get live quote");
    await wait(m, quote.shares + " ppUSDT");
    if (file) await capture(m, "share-quote");
    await click(m, "Create private payment request");
    await m
      .getByLabel("Order backup password")
      .fill("Long example test password");
    const backup = m.waitForEvent("download", { timeout: 90000 });
    await click(m, "Back up & share");
    const download = await backup;
    const saved = readFileSync(await download.path(), "utf-8");
    assert(
      !saved.includes(item) && !saved.includes("private purchase content"),
    );
    await wait(m, "Copy payment link");
    const link = await m.locator(".sale .copy input").inputValue();
    if (!verifyBNB) {
      const order = m.locator(".sale");
      await click(m, "Show QR code");
      await click(m, "Hide amounts");
      assert.equal(await order.locator(".copy input,.qr").count(), 0);
      const masked = await order.textContent();
      assert(
        !masked.includes("39.00") &&
          !masked.includes(quote.shares) &&
          !masked.includes("Canary"),
      );
      assert(masked.includes("••••"));
      if (standard && !file) {
        for (const width of [320, 360, 375, 390]) {
          await m.setViewportSize({ width, height: 820 });
          assert(
            await m.getByLabel("Search private orders").evaluate((el) => {
              const style = getComputedStyle(el),
                ctx = document.createElement("canvas").getContext("2d");
              ctx.font = style.fontSize + " " + style.fontFamily;
              return (
                ctx.measureText(el.placeholder).width <=
                  el.clientWidth -
                    parseFloat(style.paddingLeft) -
                    parseFloat(style.paddingRight) &&
                document.documentElement.scrollWidth <= innerWidth
              );
            }),
            "Orders search clipped at " + width,
          );
        }
        await m.setViewportSize({ width: 1280, height: 920 });
      }
      await click(m, "Show amounts");
      assert((await order.textContent()).includes("39.00 USDT"));
      assert.equal(await m.locator(".sale .copy input").inputValue(), link);
      assert.equal(await order.locator(".qr").count(), 0);
    }
    // Read the sealed records with the original v1 backup format. Browser
    // storage names can change without invalidating downloaded archives.
    if (file) {
      const records = await m.evaluate(() => Object.entries(localStorage));
      const prefix = receiptsPrefix(merchant.orderKey);
      const decodeV1 = (scope, data) => {
        const bytes = Buffer.from(data, "base64");
        const key = createHash("sha256")
          .update(scope + ":" + merchant.orderKey)
          .digest();
        const cipher = createDecipheriv(
          "aes-256-gcm",
          key,
          bytes.subarray(0, 12),
        );
        cipher.setAuthTag(bytes.subarray(-16));
        return JSON.parse(
          Buffer.concat([
            cipher.update(bytes.subarray(12, -16)),
            cipher.final(),
          ]).toString(),
        );
      };
      const [slot, receipt] = records.find(([k]) => k.startsWith(prefix));
      const code = slot.slice(prefix.length);
      const owner = merchant.ownerAddress.toLowerCase();
      const identity = records.find(
        ([k]) => k === merchantKey(merchant.orderKey),
      )[1];
      assert.equal(
        decodeV1("mintshade.receipts.v1:56:" + owner + ":" + code, receipt)
          .code,
        code,
      );
      assert(decodeV1("mintshade.merchant.v1:56:" + owner, identity).pk);
      assert(!records.some(([k]) => k.includes(owner)));
      console.log("PASS v1 receipt and merchant backup compatibility");
    }
    if (file) await capture(m, "merchant-order");
    assert(!decodeURIComponent(link).includes("Canary"));
    const p = await page(true);
    if (file) {
      await p.goto(link.replace("usdt=39.00", "usdt=12.00"));
      await wait(p, /Invoice differs/);
      assert.equal(await p.getByText("Connect browser wallet").count(), 0);
    }
    await p.goto(link);
    await wait(p, "Connect browser wallet");
    if (file) await capture(p, "buyer-invoice");
    if (dual && !standard)
      await p.locator(".pay-options button").last().click();
    if (standard) {
      await capture(p, "standard-" + file);
      await click(p, "Connect browser wallet");
      await click(p, "Review 39.00 USDT");
      await capture(p, "standard-review");
      assert(!transaction);
      await click(p, "Confirm on BNB Chain");
      await wait(p, /Payment submitted/);
      assert(transaction);
      assert(
        !apiBodies.some(
          (body) =>
            body.includes(publicTx) || body.includes(merchant.ownerAddress),
        ),
      );
      await click(m, "Sync & verify payments");
      await wait(m, /transfer log mismatch/);
      assert.equal(await p.getByText(/Download guide/).count(), 0);
      validReceipt = true;
      await click(m, "Retry verification");
      if (!file) await click(m, "Confirm manual delivery");
      await wait(p, "Delivered");
      if (file) await wait(p, "Download guide.txt");
      await p.reload();
      await wait(p, "Delivered");
      await click(m, "Hide amounts");
      assert(!(await m.locator(".sale").textContent()).includes("39.00"));
      await click(m, "Show amounts");
      await click(m, "Treasury");
      if (file) {
        await click(m, "Review private deposit");
        await wait(m, "Merchant Earn preview for 39");
        await click(m, "Confirm on BNB Chain");
        await wait(m, "Conversion receipt");
        assert.equal(converted.length, 1);
        assert.equal(await m.getByText("Review private deposit").count(), 0);
      } else await wait(m, /No verified receipts/);
      console.log(
        "PASS USDT to",
        file ? "private USDT" : "USDT",
        "with incorrect amount rejected and verified delivery",
      );
      await m.close();
      await p.close();
      continue;
    }
    await click(p, "Connect browser wallet");
    const count = attempts;
    await click(p, "Register wallet");
    await click(p, "Confirm on BNB Chain");
    await wait(p, "Registered");
    assert.equal(attempts, count);
    if (file && !verifyBNB) {
      await click(p, "Earn");
      await p.getByLabel("Amount · USDT").fill("25");
      await click(p, "Review deposit");
      await wait(p, "Isolated Earn preview for 25");
      await click(p, "Close");
      await click(p, "Redeem to USDT");
      await click(p, "Sync notes");
      await click(p, "My wallet");
      await click(p, "Max");
      assert.equal(await p.getByLabel("Amount · ppUSDT").inputValue(), "50");
      await click(p, "Review public redemption");
      await wait(p, "Isolated Redeem preview for 50");
      await wait(p, "Your wallet, the recipient and payout will be public.");
      await click(p, "Close");
      assert.equal(attempts, count);
      await click(p, "Pay");
      console.log(
        "PASS isolated Earn previews, max and return to buyer checkout",
      );
    }
    await click(p, "Review pay");
    await p.locator("dialog").waitFor({ timeout: 90000 });
    if (file) await capture(p, "confirm-payment");
    await click(p, "Confirm on BNB Chain");
    await wait(p, /Payment submitted/);
    if (file) await capture(p, "pending-verification");
    assert.equal(attempts, count + 1);
    assert.equal(await p.getByText(/Download guide/).count(), 0);
    await p.reload();
    await wait(p, /Payment submitted/);
    assert.equal(await p.getByText("Connect browser wallet").count(), 0);
    await click(m, "Sync & verify payments");
    await wait(m, /receipt does not confirm/);
    assert.equal(await p.getByText(/Download guide/).count(), 0);
    if (file) await capture(m, "incorrect-receipt");
    validReceipt = true;
    await click(m, "Retry verification");
    if (!file) {
      await wait(m, "Confirm manual delivery");
      await wait(p, "Verified by merchant");
      await click(m, "Confirm manual delivery");
    }
    await wait(p, "Delivered");
    if (file) await capture(m, "merchant-verified");
    const snap = await seller.session.exportAccount();
    assert.equal(
      snap.paymentRequests.find((r) => r.paymentId === decoy.paymentId).status,
      "OPEN",
    );
    assert.equal(
      snap.paymentRequests.filter((r) => r.status === "FULFILLED").length,
      1,
    );
    await capture(p, file ? "buyer-receipt" : "buyer-manual");
    if (file) {
      const fileDownload = p.waitForEvent("download", { timeout: 90000 });
      await p.getByText("Download guide.txt").click();
      const f = await fileDownload;
      assert.equal(
        readFileSync(await f.path(), "utf-8"),
        "private purchase content",
      );
      await p.reload();
      await wait(p, "Download guide.txt");
    }
    if (file && !verifyBNB) {
      await click(m, "Manage refund");
      await m.getByLabel("Verified refund address").fill(buyer.ownerAddress);
      await m.getByLabel("Refund amount (ppUSDT)").fill("1.25");
      await m.getByRole("checkbox").first().check();
      await click(m, "Queue refund");
      await click(m, "Review transfer");
      await m.locator("dialog").waitFor();
      assert.equal(payouts.length, 0);
      await click(m, "Confirm on BNB Chain");
      await wait(m, "View transaction on BscScan");
      assert.deepEqual(payouts, [["1.25", "ppUSDT", buyer.ownerAddress]]);
      await click(m, "Customers");
      await m.getByLabel("Name or alias").fill("Buyer Canary");
      await m
        .getByLabel("Contact email (optional)")
        .fill("canary@example.invalid");
      await m
        .getByLabel("Registered payout address (optional)")
        .fill(buyer.ownerAddress);
      await click(m, "Save customer");
      await m
        .locator("summary")
        .filter({ hasText: "Set up recurring invoice" })
        .click();
      await m.getByLabel("Recurring title").fill("Monthly design");
      await m.getByLabel("Recurring price (USDT)").fill("39");
      await click(m, "Save schedule");
      await click(m, "Review due invoice");
      assert.equal(
        await m.getByLabel("Payment for").inputValue(),
        "Monthly design",
      );
      await m.getByLabel("Merchant name").fill("Private studio");
      await click(m, "Review private invoice");
      await click(m, "Get live quote");
      await click(m, "Create private payment request");
      await wait(m, "Order backup password");
      await click(m, "Overview");
      await capture(m, "business-overview");
      await m
        .locator(".order-jump")
        .filter({ hasText: "Monthly design" })
        .click();
      const search = m.getByLabel("Search private orders");
      assert.match(await search.inputValue(), /^[0-9A-F]{8}$/);
      assert.equal(await m.locator(".queue-row:visible").count(), 1);
      await search.fill("");
      assert.equal(await m.locator(".queue-row:visible").count(), 2);
      await click(m, "Customers");
      assert.equal(await m.getByText("Review due invoice").count(), 0);
      await click(m, "Payroll");
      await m.getByLabel("Buyer Canary · ppUSDT").fill("0.125");
      await click(m, "Queue payroll");
      await click(m, "Review transfer");
      await click(m, "Confirm on BNB Chain");
      await wait(m, "View transaction on BscScan");
      assert.deepEqual(payouts[1], ["0.125", "ppUSDT", buyer.ownerAddress]);
      await click(m, "Reports");
      const csv = m.waitForEvent("download", { timeout: 90000 });
      await click(m, "Export CSV");
      const report = readFileSync(await (await csv).path(), "utf8");
      assert(
        report.includes("Payroll") &&
          report.includes("Refund") &&
          report.includes("Confirmed") &&
          !report.includes("Canary"),
      );
      await click(m, "Treasury");
      await wait(m, "1.25%");
      await m.getByLabel("Target reserve (ppUSDT)").fill("50");
      await click(m, "Save reserve target");
      await wait(m, "Reserve shortfall");
      await m.setViewportSize({ width: 390, height: 844 });
      await capture(m, "treasury-mobile");
      await click(m, "More");
      await click(m.getByRole("dialog", { name: "Menu" }), "Privacy Center");
      await wait(m, "Who can see what?");
      await capture(m, "privacy-live");
      await click(m, "Copilot");
      await wait(m, "Mintshade Copilot");
      await capture(m, "copilot-live");
      await click(m, "Store writer");
      await m.getByLabel("Public product name").fill("Monthly kit");
      await click(m, "Review product");
      if (await m.locator(".kind-chooser").count())
        await m.locator("[data-kind=digital]").click();
      await m.locator(".product-extra summary").click();
      await m.getByLabel("Merchant name").fill("Studio");
      await m.getByLabel("Amount (USDT)").fill("39");
      await m.getByLabel("Private merchant note").fill("Canary per-buyer note");

      await m.locator("dialog input[type=file]").setInputFiles({
        name: "pack.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("reusable contents"),
      });
      await click(m, "Review checkout");
      await click(m, "Get live quote");
      await click(m, "Create private payment request");
      await wait(m, "Monthly kit");
      await click(m, "Overview");
      await click(m, "More");
      await click(m.getByRole("dialog", { name: "Menu" }), "Products");
      await click(m, "New checkout");
      assert.equal(
        await m.getByLabel("Private merchant note").inputValue(),
        "",
      );
      assert.equal(
        await m.getByLabel("Product name").inputValue(),
        "Monthly kit",
      );
      await wait(m, "Selected · pack.txt");
      await click(m, "Close");
      await click(m, "More");
      await click(m.getByRole("dialog", { name: "Menu" }), "Backup & recovery");
      await m
        .getByLabel("Backup password", { exact: true })
        .fill("Sealed commerce example pass");
      const exportEvent = m.waitForEvent("download", { timeout: 90000 });
      await click(m, "Download encrypted backup");
      const exportPath = await (await exportEvent).path();
      const full = readFileSync(exportPath, "utf8");
      assert(
        !full.includes("Canary") && !full.includes("canary@example.invalid"),
      );
      await m.getByLabel("Restore encrypted backup").setInputFiles({
        name: "backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(full),
      });
      await m
        .getByLabel("Backup password", { exact: true })
        .fill("Sealed commerce example pass");
      await click(m, "Check backup");
      await wait(m, "Valid full backup");
      assert(
        !(await m.evaluate(() =>
          JSON.stringify(localStorage).includes("Canary"),
        )),
      );
      console.log(
        "PASS encrypted contacts, recurring draft, confirmed mock refund and pay run, CSV, treasury, mobile, Privacy Center, Copilot, verified backup",
      );
    }
    if (!file) {
      await click(m, "Treasury");
      await m.getByRole("button", { name: /Review redemption/ }).click();
      await wait(m, "Merchant Redeem preview for " + quote.shares);
      await click(m, "Confirm on BNB Chain");
      await wait(m, "Conversion receipt");
      assert.equal(converted.length, 1);
      assert(converted[0][2]);
      console.log("PASS private USDT to USDT using the matched note");
    }
    for (const body of apiBodies) {
      assert(
        !body.includes(item) &&
          !body.includes("Canary") &&
          !body.includes("canary@example.invalid") &&
          !body.includes("private purchase content") &&
          !body.includes(chain.note.txHash) &&
          !body.includes("paymentId"),
      );
    }
    console.log(
      "PASS",
      file ? "encrypted file" : "manual",
      "invoice, registration, tagged SDK event, wrong receipt blocked, verified delivery, buyer receipt",
    );
    await m.close();
    await p.close();
  }
  assert.equal(attempts, verifyBNB ? 1 : 2);
  assert.equal(registrations, verifyBNB ? 1 : 2);
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(errors);
  for (const p of pages)
    if (!p.isClosed())
      console.error((await p.locator("body").innerText()).slice(-1950));
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
  orders?.close();
}

// Terminate the SDK prover worker pool after the standalone browser suite.
process.exit(process.exitCode || 0);
