import { isAddress, zeroAddress, formatUnits, parseUnits } from "viem";
import { id } from "./model.ts";

type Wallet = { orderKey: string };
export type Contact = {
  id: string;
  name: string;
  contact: string;
  address: string;
  archived?: boolean;
};
export type Schedule = {
  id: string;
  customerId: string;
  title: string;
  price: number;
  next: string;
  period: "Monthly" | "Weekly" | "Quarterly";
  anchor: number;
  paused?: boolean;
};
export type Payout = {
  id: string;
  kind: "Payroll" | "Refund";
  ref: string;
  name: string;
  address: string;
  amount: string;
  token: "BNB" | "ppUSDT";
  time: number;
  state: "Queued" | "Review required" | "Confirmed" | "Canceled";
  hash?: string;
};
export type Book = {
  acceptPublic?: boolean;
  settle?: "USDT" | "ppUSDT";
  conversions?: Record<string, string>;
  store: string;
  contacts: Contact[];
  schedules: Schedule[];
  payouts: Payout[];
  reserve: string;
  workspace?: string;
  reminders: boolean;
  handled: string[];
};
const empty = (): Book => ({
  store: "",
  contacts: [],
  schedules: [],
  payouts: [],
  reserve: "0",
  reminders: false,
  handled: [],
});
const encoder = new TextEncoder();
async function vault(a: Wallet) {
  const digest = (domain: string) =>
    crypto.subtle.digest("SHA-256", encoder.encode(domain + ":" + a.orderKey));
  const key = await crypto.subtle.importKey(
    "raw",
    await digest("mintshade.business.book.v1"),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const slot =
    "mintshade.business." +
    Array.from(
      new Uint8Array(await digest("mintshade.business.slot.v1")),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
  return { slot, key };
}
function validate(data: unknown): Book {
  const b = data as Book;
  if (
    !b ||
    (b.acceptPublic !== undefined && typeof b.acceptPublic !== "boolean") ||
    (b.settle !== undefined && !["USDT", "ppUSDT"].includes(b.settle)) ||
    (b.conversions !== undefined &&
      (!b.conversions ||
        typeof b.conversions !== "object" ||
        Array.isArray(b.conversions) ||
        Object.entries(b.conversions).some(
          ([k, v]) =>
            !/^0x[0-9a-f]{64}$/i.test(k) ||
            (v !== "Review required" && !/^0x[0-9a-f]{64}$/i.test(v)),
        ))) ||
    typeof b.store !== "string" ||
    !Array.isArray(b.contacts) ||
    !Array.isArray(b.schedules) ||
    !Array.isArray(b.payouts) ||
    !Array.isArray(b.handled) ||
    (b.workspace && !/^[a-f0-9]{64}$/.test(b.workspace))
  )
    throw Error("Invalid business backup.");
  for (const p of b.payouts) {
    checkAmount(p.amount);
    checkAddress(p.address);
    if (
      !["BNB", "ppUSDT"].includes(p.token) ||
      !["Refund", "Payroll"].includes(p.kind) ||
      !["Queued", "Review required", "Confirmed", "Canceled"].includes(p.state)
    )
      throw Error("Invalid payout record.");
  }
  return b;
}
async function load(a: Wallet) {
  const { slot, key } = await vault(a);
  const raw = localStorage.getItem(slot);
  if (!raw) return { slot, key, raw, value: empty() };
  const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  const data = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.slice(0, 12) },
    key,
    bytes.slice(12),
  );
  return {
    slot,
    key,
    raw,
    value: validate(JSON.parse(new TextDecoder().decode(data))),
  };
}
export async function readBook(a: Wallet) {
  return (await load(a)).value;
}
// Serialize same-origin writers, including across tabs. Never broadcast before a durable payout intent.
export async function changeBook(a: Wallet, fn: (b: Book) => Book) {
  async function update() {
    const { key, slot, raw, value } = await load(a);
    const updated = validate(fn(value));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        key,
        encoder.encode(JSON.stringify(updated)),
      ),
    );
    const bytes = new Uint8Array(12 + data.length);
    bytes.set(iv);
    bytes.set(data, 12);
    let text = "";
    for (let i = 0; i < bytes.length; i += 16384)
      text += String.fromCharCode(...bytes.subarray(i, i + 16384));
    if (localStorage.getItem(slot) !== raw)
      throw Error("Business data changed in another tab. Refresh first.");
    localStorage.setItem(slot, btoa(text));
    return updated;
  }
  return navigator.locks
    ? navigator.locks.request("mintshade-book", update)
    : update();
}
export async function restoreBook(a: Wallet, raw: unknown) {
  if (!raw) return;
  const restored = validate(raw);
  const merge = <T extends { id: string }>(current: T[], backup: T[]) => [
    ...current,
    ...backup.filter((x) => !current.some((c) => c.id === x.id)),
  ];
  await changeBook(a, (b) => ({
    ...b,
    store: b.store || restored.store,
    acceptPublic: b.acceptPublic ?? restored.acceptPublic,
    settle: b.settle ?? restored.settle,
    conversions: { ...restored.conversions, ...b.conversions },
    workspace: b.workspace || restored.workspace,
    reserve: b.reserve === "0" ? restored.reserve : b.reserve,
    contacts: merge(b.contacts, restored.contacts),
    schedules: merge(b.schedules, restored.schedules),
    handled: [...new Set([...b.handled, ...restored.handled])],
    payouts: merge(b.payouts, restored.payouts).map((p) => {
      const saved = restored.payouts.find((x) => x.id === p.id);
      if (!saved || p.state === "Confirmed") return p;
      if (saved.state === "Confirmed" || saved.state === "Review required")
        return saved;
      // A stale queue could have been sent since the backup.
      return p.state === "Queued" && !b.payouts.some((x) => x.id === p.id)
        ? { ...p, state: "Review required" }
        : p;
    }),
  }));
}
export const localDay = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
export function advance(s: Schedule) {
  const date = new Date(s.next + "T12:00:00Z");
  if (s.period === "Weekly") date.setUTCDate(date.getUTCDate() + 7);
  else {
    date.setUTCMonth(date.getUTCMonth() + (s.period === "Monthly" ? 1 : 3), 1);
    const last = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
    ).getUTCDate();
    date.setUTCDate(Math.min(s.anchor, last));
  }
  return date.toISOString().slice(0, 10);
}
export function checkAmount(s: string) {
  if (!/^(0|[1-9]\d{0,15})(\.\d{1,18})?$/.test(s) || parseUnits(s, 18) <= 0n)
    throw Error("Enter a positive amount, up to 18 decimal places.");
  return parseUnits(s, 18);
}
export function checkAddress(s: string) {
  if (!isAddress(s) || s === zeroAddress)
    throw Error("Enter a valid registered BNB Chain address.");
}
export const paidOut = (rows: Payout[], ref: string) =>
  rows
    .filter(
      (p) => p.kind === "Refund" && p.ref === ref && p.state !== "Canceled",
    )
    .reduce((sum, p) => sum + checkAmount(p.amount), 0n);
export const unitsText = (v: bigint) => formatUnits(v, 18);
export function queue(
  b: Book,
  rows: Omit<Payout, "id" | "state" | "time">[],
  limit?: bigint,
) {
  const payouts = b.payouts.slice();
  if (!rows.length) throw Error("Select at least one recipient.");
  for (const row of rows) {
    checkAddress(row.address);
    const amount = checkAmount(row.amount);
    if (row.kind === "Refund") {
      if (!limit || paidOut(payouts, row.ref) + amount > limit)
        throw Error("This exceeds the unrefunded amount.");
    } else if (
      payouts.some(
        (p) =>
          p.kind === row.kind &&
          p.address.toLowerCase() === row.address.toLowerCase() &&
          p.ref.toLowerCase() === row.ref.toLowerCase() &&
          p.state !== "Canceled",
      )
    )
      throw Error("This address already has a payout for that run.");
    payouts.unshift({ ...row, id: id(), state: "Queued", time: Date.now() });
  }
  return { ...b, payouts };
}
export function transition(
  b: Book,
  id: string,
  from: Payout["state"],
  to: Payout["state"],
  hash?: string,
) {
  const current = b.payouts.find((p) => p.id === id);
  if (
    current?.state !== from ||
    !(
      (from === "Queued" && ["Review required", "Canceled"].includes(to)) ||
      (from === "Review required" &&
        to === "Confirmed" &&
        /^0x[a-fA-F0-9]{64}$/.test(hash || ""))
    )
  )
    throw Error("Payout state changed. Refresh before proceeding.");
  return {
    ...b,
    payouts: b.payouts.map((p) =>
      p.id === id ? { ...p, state: to, hash, time: Date.now() } : p,
    ),
  };
}
export function csv(rows: (string | number)[][]) {
  return rows
    .map((row) =>
      row
        .map(
          (val) =>
            '"' +
            String(val)
              .replace(/^[\s]*[=+@-]/, (m) => "'" + m)
              .replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
}
