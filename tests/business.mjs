import assert from "node:assert/strict";
import { test } from "node:test";
globalThis.location = new URL("https://test.invalid");
const items = new Map();
globalThis.localStorage = {
  getItem: (k) => items.get(k) ?? null,
  setItem: (k, v) => items.set(k, v),
};
const {
  queue,
  transition,
  paidOut,
  changeBook,
  readBook,
  restoreBook,
  checkAmount,
  advance,
  csv,
} = await import("../src/business.ts");
const a = { orderKey: "a" },
  b = { orderKey: "b" };
const row = {
  kind: "Payroll",
  name: "Test",
  ref: "May",
  address: "0x" + "1".repeat(40),
  amount: "2",
  token: "ppUSDT",
};
test("Recurring drafts preserve monthly anchors, including leap day", () => {
  const monthly = { period: "Monthly", next: "2024-01-31", anchor: 31 };
  const feb = advance(monthly);
  assert.equal(feb, "2024-02-29");
  assert.equal(advance({ ...monthly, next: feb }), "2024-03-31");
  assert.equal(advance({ ...monthly, period: "Quarterly" }), "2024-04-30");
  assert.equal(advance({ ...monthly, period: "Weekly" }), "2024-02-07");
});
test("Encrypted workspace isolation, restore without requeuing and tamper detection", async () => {
  const book = await changeBook(a, (v) =>
    queue(
      {
        ...v,
        store: "Canary",
        contacts: [
          { id: "abc", name: "sensitive", contact: "email", address: "" },
        ],
      },
      [row],
    ),
  );
  assert.equal((await readBook(a)).contacts[0].name, "sensitive");
  assert(!JSON.stringify([...items]).includes("Canary"));
  assert.equal((await readBook(b)).contacts.length, 0);
  await restoreBook(b, book);
  await restoreBook(b, book);
  assert.equal((await readBook(b)).payouts.length, 1);
  assert.equal((await readBook(b)).payouts[0].state, "Review required");
  const k = [...items.keys()][0];
  items.set(k, items.get(k).slice(8));
  await assert.rejects(readBook(a));
});
test("Prevent duplicate payout, replay and over-refund to the last wei", async () => {
  const original = await readBook({ orderKey: "test" });
  assert.throws(() => queue(original, [row, row]));
  const p = queue(original, [row]);
  const id = p.payouts[0].id;
  assert.throws(() =>
    transition(p, id, "Queued", "Confirmed", "0x" + "1".repeat(64)),
  );
  const start = transition(p, id, "Queued", "Review required");
  assert.throws(() => transition(start, id, "Queued", "Review required"));
  assert.throws(() => transition(start, id, "Review required", "Canceled"));
  const final = transition(
    start,
    id,
    "Review required",
    "Confirmed",
    "0x" + "1".repeat(64),
  );
  assert.throws(() => queue(final, [row]));
  const refund = { ...row, kind: "Refund", amount: "1.000000000000000001" };
  const r = queue(final, [refund], checkAmount("2"));
  assert.throws(() => queue(r, [{ ...refund, amount: "1" }], checkAmount("2")));
  const full = queue(
    r,
    [{ ...refund, amount: "0.999999999999999999" }],
    checkAmount("2"),
  );
  assert.equal(paidOut(full.payouts, "May"), checkAmount("2"));
  for (const val of ["1e5", "-1", "NaN", "0", "1.2345678901234567899"])
    assert.throws(() => checkAmount(val));
  assert.match(csv([["=DANGER", 'a"b']]), /^"'=DANGER","a""b"$/);
});
