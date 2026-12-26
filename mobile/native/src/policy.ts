export const origin = "https://mintshade.vercel.app";
export const start = origin + "/";
export const routes = [
  "Overview",
  "Deposit",
  "Send",
  "Request",
  "Earn",
  "Redeem",
  "Withdraw",
  "Swap",
  "Orders",
  "Products",
  "Customers",
  "Reports",
  "Payroll",
  "Treasury",
  "Copilot",
  "Privacy Center",
  "Backup & recovery",
  "Team & API",
] as const;
export type Route = (typeof routes)[number];
export type EventRow = {
  key: string;
  status: string;
  amount: string;
  time: number;
};
export type Funds = {
  address: string;
  usdt: string;
  gas: string;
  privateUsd: string;
  hidden: boolean;
};
export const empty: Funds = {
  address: "",
  usdt: "",
  gas: "",
  privateUsd: "",
  hidden: false,
};
export const short = (s: string) => s.slice(0, 6) + "…" + s.slice(-4);
export const validAddress = (s: unknown): s is string =>
  typeof s === "string" && /^0x[\da-fA-F]{40}$/.test(s);
export function checkout(s: unknown): s is string {
  return (
    typeof s === "string" &&
    s.length <= 12100 &&
    /^https:\/\/mintshade\.vercel\.app\/(?:index\.html)?#pay\/[a-zA-Z0-9_./?=&%+~*-]+$/.test(
      s,
    ) &&
    !/\s/.test(s)
  );
}
export function allowedPage(url: string) {
  return url === start || url === start + "index.html" || checkout(url);
}
export function amount(s: unknown) {
  return typeof s === "string" && /^<?\d{1,24}(\.\d{1,18})?$/.test(s) ? s : "";
}
export function eventRow(data: unknown, time = Date.now()): EventRow | null {
  if (!data || typeof data !== "object") return null;
  const { key, status, amount: total } = data as EventRow;
  if (
    typeof key !== "string" ||
    !/^([A-F0-9]{8}|0x[a-fA-F0-9]{64})$/.test(key) ||
    typeof status !== "string" ||
    ![
      "Submitted",
      "Verified",
      "Delivered",
      "Expired",
      "Canceled",
      "Broadcast",
    ].includes(status)
  )
    return null;
  if (key.startsWith("0x") !== (status === "Broadcast")) return null;
  return { key, status, time, amount: amount(total) };
}
export function mergeRows(previous: EventRow[], rows: EventRow[]) {
  const map = new Map(previous.map((r) => [r.key, r]));
  let notify = false;
  for (const row of rows) {
    const old = map.get(row.key);
    if (
      old &&
      (old.status === "Delivered" ||
        old.status === row.status ||
        (old.status === "Verified" && row.status !== "Delivered"))
    )
      continue;
    if (
      old &&
      ["Verified", "Delivered"].includes(row.status) &&
      old.status !== "Verified"
    )
      notify = true;
    map.set(row.key, { ...row, amount: row.amount || old?.amount || "" });
  }
  return {
    events: [...map.values()].sort((a, b) => b.time - a.time).slice(0, 50),
    notify,
  };
}
