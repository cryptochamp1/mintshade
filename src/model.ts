import type { ProductFields } from "./products";
export const assets = ["USDT", "BNB", "ppUSDT"] as const;
export type Token = (typeof assets)[number];
export const prices = { USDT: 1, BNB: 612.5, ppUSDT: 1.04 };
export const money = (x: number) =>
  x.toLocaleString("en-US", { style: "currency", currency: "USD" });
export const qty = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 6 });
export const round = (n: number) => Math.round(n * 1e8) / 1e8;
export const id = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
export const when = (t: number) =>
  new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export type Entry = {
  id: string;
  title: string;
  kind: string;
  detail: string;
  time: number;
  amount: number;
  token: Token;
  shield: boolean;
};
export type Offer = ProductFields & {
  id: string;
  title: string;
  desc: string;
  price: number;
  image: string;
  active: boolean;
  delivery: string;
  file?: string;
  filename?: string;
  kind: "product" | "invoice" | "link";
  customer?: string;
  internalNote?: string;
  customerId?: string;
  scheduleId?: string;
  due?: string;
};
// Private drafts exist only in the live wallet handoff, never in the demo State.
export type InvoiceDraft = { offer: Offer; store: string };
export type Order = {
  id: string;
  offer: string;
  title: string;
  price: number;
  time: number;
  status: string;
  kind: Offer["kind"];
};
export type Person = {
  id: string;
  name: string;
  address: string;
  amount: number;
};
export type State = {
  key: string;
  store: string;
  name: string;
  about: string;
  hide: boolean;
  balances: Record<Token, number>;
  history: Entry[];
  offers: Offer[];
  orders: Order[];
  people: Person[];
  read: number;
};
export const total = (b: State["balances"]) =>
  assets.reduce((v, a) => v + prices[a] * b[a], 0);
export function seed(): State {
  const day = 86400000,
    now = Date.now();
  function entry(
    title: string,
    kind: string,
    detail: string,
    age: number,
    amount: number,
    token: Token,
    shield = true,
  ) {
    return {
      id: id(),
      title,
      kind,
      detail,
      time: now - day * age,
      amount,
      token,
      shield,
    };
  }
  const product = (
    title: string,
    desc: string,
    price: number,
    image: string,
  ): Offer => ({
    id: id(),
    title,
    desc,
    price,
    image,
    active: true,
    delivery: "Manual",
    kind: "product",
  });
  return {
    key: id(),
    store: "North Studio",
    name: "Alex Morgan",
    about: "Digital resources for designers and independent studios.",
    hide: false,
    read: 0,
    balances: { USDT: 14285.42, BNB: 6.4, ppUSDT: 6250 },
    history: [
      entry(
        "Payment received",
        "Received",
        "Studio Forma",
        0.018,
        1250,
        "USDT",
      ),
      entry("Sent to Maya Chen", "Sent", "Design services", 0.13, -320, "USDT"),
      entry(
        "Demo sale",
        "Store",
        "Landscape collection",
        0.77,
        89,
        "USDT",
        false,
      ),
      entry("Yield deposit", "Earn", "USDT → ppUSDT", 1.12, 625, "ppUSDT"),
      entry(
        "Swapped BNB",
        "Swap",
        "0.5 BNB → USDT",
        1.4,
        306.25,
        "USDT",
        false,
      ),
      entry("Payment received", "Received", "Orbit Labs", 2.7, 1450, "USDT"),
      entry("Payroll", "Payroll", "Monthly pay run", 3.4, -750, "USDT"),
      entry("Wallet deposit", "Received", "BNB Chain", 7, 2.5, "BNB", false),
    ],
    offers: [
      product(
        "Landscape collection",
        "A collection of editorial landscape wallpapers for desktop and mobile.",
        89,
        "./shore.webp",
      ),
      product(
        "Studio identity kit",
        "Logo grids, colour styles and typography templates for a new brand.",
        125,
        "ink",
      ),
      product(
        "Design consultation",
        "A private 60 minute session to review your next product.",
        250,
        "mint",
      ),
    ],
    orders: [],
    people: [
      { id: id(), name: "Maya Chen", address: "maya@example.com", amount: 320 },
      { id: id(), name: "Eli Rivera", address: "eli@example.com", amount: 430 },
    ],
  };
}
export function transfer(
  s: State,
  amount: number,
  token: Token,
  title: string,
  kind: string,
  detail: string,
  shield: boolean,
  ref = id(),
): State {
  if (
    !Number.isFinite(amount) ||
    Math.abs(amount) < 1e-8 ||
    Math.abs(amount) > 1e9
  )
    throw Error("Enter a valid amount.");
  if (s.history.some((h) => h.id === ref)) return s;
  if (round(s.balances[token] + amount) < 0)
    throw Error("Insufficient " + token + " balance.");
  return {
    ...s,
    balances: { ...s.balances, [token]: round(s.balances[token] + amount) },
    history: [
      { id: ref, time: Date.now(), title, kind, detail, amount, token, shield },
      ...s.history,
    ],
  };
}
export function reconcile(s: State, orders: Order[]) {
  let next = { ...s, orders };
  for (const o of orders) {
    next = transfer(
      next,
      o.price,
      "USDT",
      o.kind === "product" ? "Demo sale" : "Demo payment",
      o.kind === "product" ? "Store" : "Received",
      o.title,
      false,
      o.id,
    );
    if (o.status === "Refunded")
      next = transfer(
        next,
        -o.price,
        "USDT",
        "Demo refund",
        "Sent",
        o.title,
        false,
        o.id + "-refund",
      );
  }
  return next;
}
export const hosted =
  location.protocol.startsWith("http") &&
  !["app.mintshade.local", "localhost.invalid"].includes(location.hostname);
export async function api(path: string, body?: object, key?: string) {
  const r = await fetch("./api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(key ? { Authorization: "Bearer " + key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  if (!r.headers.get("content-type")?.includes("application/json"))
    throw Error("Store service unavailable. Run the Mintshade server.");
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Request failed");
  return result;
}
export async function shopId(key: string) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
    ),
  ]
    .slice(0, 16)
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
}
