import { test } from "node:test";
import assert from "node:assert/strict";
import {
  draftInvoice,
  sensitive,
  advise,
  planTreasury,
  neutralTitle,
  privacyHints,
} from "../src/copilotEngine.ts";
import {
  writeCopy,
  languages,
  formats,
  tagline,
  isReady,
} from "../src/copilotWriting.ts";
test("Copilot separates merchant notes and avoids guessing amounts or due dates", () => {
  const invoice = draftInvoice(
    "Bill Acme 800 USDT for the March retainer. Internal note: Project Fern.",
  ).draft;
  assert.equal(invoice.title, "Monthly retainer");
  assert.equal(invoice.price, 800);
  assert.equal(invoice.privateNote, "Project Fern.");
  const isolated = draftInvoice(
    "Invoice 15 USDT. Internal note: software attachment due 2099-06-01",
  ).draft;
  assert.equal(isolated.title, "Professional services");
  assert.equal(isolated.price, 15);
  assert.equal(isolated.delivery, "Manual");
  assert.equal(isolated.due, undefined);
  assert.equal(
    draftInvoice("Design. Internal note: 50 USDT").draft.price,
    undefined,
  );
  assert.equal(neutralTitle("Confidential design for Maya"), "Design services");
  assert.equal(
    draftInvoice("Invoice USDT 39.50 for logo due 2099-01-31").draft.due,
    "2099-01-31",
  );
  assert.equal(
    draftInvoice("Invoice 39 USDT due 2099-02-31").draft.due,
    undefined,
  );
  for (const questionable of [
    "50 USD",
    "39.001 USDT",
    "39 USDT and 25 USDT",
    "Split 89 USDT",
    "39 USDT paid",
    "250 EUR or USDT 350",
    "39 usdt plus taxes",
    "$50 USDT",
    "120 USDT with 20% discount",
    "-50 USDT",
    "Invoice ,50 USDT",
    "300.50 USDT or BNB",
    "0 USDT",
    "1,500 USDT",
    "0.001 USDT",
    "39 USDT plus 10",
    "USDT 35.099",
  ])
    assert.equal(
      draftInvoice(questionable).draft.price,
      undefined,
      questionable,
    );
  assert.equal(draftInvoice("Artwork for 800 USDT.").draft.price, 800);
});
test("Sensitive input filters and public title warnings", () => {
  for (const text of [
    "#pay/secret",
    "Client: client@example.org",
    "https://example.org/",
    "0x" + "b".repeat(40),
    "ms_team_" + "4".repeat(64),
    "token: " + "t".repeat(40),
    "OTP 409510",
    "seed phrase",
    "tel +1 555 222 1234",
    "http\u200bs://example.test/",
    "one two three four five six seven eight nine ten eleven twelve",
  ]) {
    assert.equal(sensitive(text), true, text);
    assert.throws(() => draftInvoice(text));
    assert.throws(() => writeCopy(text, "Course", "English", false));
  }
  assert.ok(privacyHints("Project Atlas 29").length);
  assert.equal(privacyHints("Professional services").length, 0);
});
test("Questions use bounded, current-order views with deterministic arithmetic and masking", () => {
  const now = Date.now(),
    c = {
      balances: { USDT: 100, BNB: 3, ppUSDT: 0 },
      hide: false,
      pendingInvoices: 2,
      orders: [
        { price: 35, time: now, status: "Delivered" },
        { price: 20, time: now, status: "Open" },
        { price: 15.99, time: now, status: "Verified" },
        { price: 34.01, time: now - 20 * 86400000, status: "Paid" },
        { price: 19, time: now, status: "Refunded" },
      ],
    };
  const ask = (q) => advise(q, c, false, now).heading;
  assert.equal(ask("How many orders?"), "5 recorded");
  assert.equal(ask("Revenue in the last 7 days"), "50.99 USDT");
  assert.equal(ask("Revenue in the last 30 days"), "85.00 USDT");
  assert.equal(ask("Open invoices"), "Pending invoices");
  assert.equal(ask("Orders awaiting delivery"), "2 to review");
  assert.equal(ask("Total refunds"), "19.00 USDT");
  assert.equal(ask("What stays private?"), "Review what is visible");
  assert.equal(ask("Payment still pending"), "Check the merchant wallet");
  assert.equal(ask("Payment attempt locked"), "Pause and check both sides");
  assert.equal(ask("Pay 250 USDT"), "Read-only assistance");
  assert.equal(ask("Revenue today"), "Choose a supported date range");
  assert.equal(
    advise("Wallet balances", { ...c, hide: true }).heading,
    "Amounts hidden",
  );
  assert.equal(
    advise("Wallet balances", { ...c, hide: false }).heading,
    "Current balances",
  );
  assert.equal(ask("xyz"), "Check the source");
});
test("Store copy works offline and only menu values reach opt-in browser generation", async (t) => {
  for (const l of Object.keys(languages))
    for (const f of Object.keys(formats)) {
      const copy = writeCopy("Studio kit", f, l, true);
      assert.ok(copy.includes("Studio kit"));
      assert.ok(!copy.includes("undefined"));
    }
  const prev = Object.getOwnPropertyDescriptor(globalThis, "LanguageModel");
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, "LanguageModel", prev);
    else delete globalThis.LanguageModel;
  });
  let calls = 0,
    destroyed = false;
  globalThis.LanguageModel = {
    availability: async () => "downloadable",
    create: async () => {
      calls++;
    },
  };
  const signal = new AbortController().signal;
  assert.equal(await isReady(), false);
  await assert.rejects(tagline("Course", "English", signal));
  assert.equal(calls, 0);
  globalThis.LanguageModel = {
    availability: async () => "available",
    create: async () => ({
      prompt: async (s) => {
        calls++;
        assert.ok(s.includes("Course") && s.includes("Türkçe"));
        return "Yeni fikirler keşfedin";
      },
      destroy: () => {
        destroyed = true;
      },
    }),
  };
  await assert.rejects(tagline("Bad private prompt", "Türkçe", signal));
  assert.equal(
    await tagline("Course", "Türkçe", signal),
    "Yeni fikirler keşfedin",
  );
  assert.equal(calls, 1);
  assert.equal(destroyed, true);
});

test("Live balances stay in shielded units and invoice revenue counts only verified or delivered records", () => {
  const now = Date.now();
  const context = {
    balances: { USDT: 0, BNB: 0.05, ppUSDT: 12 },
    shareWei: "12000000000000000001",
    live: true,
    hide: false,
    orders: [
      "Verified",
      "Delivered",
      "Open",
      "Submitted",
      "Reserved",
      "Expired",
      "Paid",
      "Awaiting delivery",
    ].map((status, i) => ({ price: (i + 1) * 2, time: now, status })),
  };
  const plan = planTreasury(context, "1.5", "0.5");
  assert.equal(plan.balance, "12.000000000000000001 ppUSDT");
  assert.equal(plan.remaining, "10.000000000000000001 ppUSDT");
  assert.equal(
    planTreasury(context, "10", "2.000000000000000002").shortfall,
    true,
  );
  assert.equal(
    planTreasury(context, "10", "2.000000000000000002").remaining,
    "0.000000000000000001 ppUSDT",
  );
  assert.equal(planTreasury(context, "1e3", "").remaining, undefined);
  assert.equal(planTreasury({ ...context, hide: true }, "", ""), undefined);
  const answer = advise("Wallet balances", context);
  assert.equal(answer.heading, "Shielded balances");
  assert.equal(answer.page, "Treasury");
  assert(!answer.body.includes("0 USDT"));
  const withWallet = {
    ...context,
    publicWallet: { bnb: "0.001", usdt: "8.45" },
  };
  assert.match(
    advise("Wallet balances", withWallet).body,
    /8.45 USDT and 0.001 BNB/,
  );
  assert(
    !advise("Wallet balances", { ...withWallet, hide: true }).body.includes(
      "8.45",
    ),
  );
  const revenue = advise("Revenue in the last 30 days", context, false, now);
  assert.equal(revenue.heading, "6.00 USDT");
  assert.match(revenue.body, /Updated in the last 30 days/);
  assert.match(revenue.body, /Invoice face value of 2/);
  assert.equal(
    advise("Orders awaiting delivery", context).heading,
    "1 to review",
  );
  assert.equal(
    advise("Total refunds", context).heading,
    "Refund history unavailable",
  );
});

test("Suggested troubleshooting topics route to local instructions", () => {
  const context = {
    hide: false,
    balances: { ppUSDT: 0, BNB: 0, USDT: 0 },
    orders: [],
  };
  const examples = {
    "My payment is missing": "Check the merchant wallet",
    "Payment attempt locked": "Pause and check both sides",
    "Quote expired": "Request a fresh quote",
    "Insufficient balance": "Check the largest active note",
    "Restore backup": "Recover from a backup",
    "Connect wallet": "Check the wallet connection",
    "What stays private?": "Review what is visible",
    "How does yield work?": "Understand yield-bearing shares",
    "How do swaps work?": "Review the swap destination",
    "Withdraw or redeem?": "Choose an exit carefully",
  };
  for (const [prompt, heading] of Object.entries(examples))
    assert.equal(advise(prompt, context, true).heading, heading, prompt);
});

test("Copilot checks only this session's backup and preserves safe service names", () => {
  const ctx = {
    live: true,
    orders: [],
    balances: { USDT: 0, BNB: 0, ppUSDT: 0 },
    hide: true,
  };
  for (const prompt of [
    "Is my wallet backed up?",
    "Check my backup",
    "Backup status",
  ]) {
    const a = advise(prompt, ctx);
    assert.equal(a.heading, "Backup not verified this session");
    assert.equal(a.page, "Recovery");
    assert.equal(
      advise(prompt, { ...ctx, backupVerified: true }).heading,
      "Backup checked this session",
    );
  }
  assert.equal(advise("Restore backup", ctx).heading, "Recover from a backup");
  assert.deepEqual(
    draftInvoice("Create an invoice for 25 USDT for logo design.").draft,
    { title: "Logo design", price: 25, delivery: "Manual" },
  );
  assert.equal(
    draftInvoice(
      "Invoice Maya for logo design 25 USDT. Internal note: video editing",
    ).draft.title,
    "Logo design",
  );
  assert.equal(
    draftInvoice("Invoice 25 USDT. Private note: logo design").draft.title,
    "Professional services",
  );
});
