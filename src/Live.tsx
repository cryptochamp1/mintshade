import { labels } from "./products";
import { DetailsForm } from "./Delivery";
import { phone, useMobileSession } from "./mobileSession";
import { display } from "./earnPosition.ts";
import { Options, Methods, StandardPayment } from "./Checkout";
import { type PublicWallet, publicWallet, verifyPublic } from "./publicPayment";
import { loadBeforeUnlock } from "./loadBeforeUnlock";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Wallet,
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Download,
  Mail,
  ArrowRight,
  ChevronDown,
  UsersRound,
  LockKeyhole,
  ReceiptText,
  Plus,
} from "lucide-react";
import { type EIP1193Provider, formatUnits, parseUnits } from "viem";
import {
  type Account,
  unlock,
  quoteInvoice,
  native,
  tokens,
  share,
} from "./pool";
import { Logo, Field, Line, CopyBox, Modal } from "./ui";
import { hosted, id } from "./model";
import { readAsset } from "./orderStorage";
import { Business, desk } from "./MerchantDesk";
import { Earn } from "./Earn";
import {
  readBook,
  changeBook,
  advance,
  localDay,
  transition,
  type Payout,
  type Book,
} from "./business";
import { Copilot, PrivacyCenter, type Draft } from "./Copilot";
import { type Composition, Editor } from "./commerce";
import { OrderQueue, BuyerOrder } from "./PrivateOrders";
import {
  loadSales,
  saveSale,
  makeBackup,
  restoreBackup,
  verifyBackup,
  rememberSubmission,
  matchNote,
  issue,
  service,
  parseLink,
  type Invoice,
  type Status,
  type Quote,
  type Sale,
} from "./settlement";
import "./settlement.css";
import {
  Welcome,
  Workspace,
  WalletActions,
  Network,
  walletItems,
} from "./Workspace";
const format = (x: string | bigint) => formatUnits(BigInt(x), 18);
type Snapshot = Awaited<ReturnType<Account["session"]["exportAccount"]>>;
const modes = [
  "Deposit",
  "Request",
  "Orders",
  "Send",
  "Earn",
  "Withdraw",
  "Redeem",
  "Swap",
  "Business",
  "Copilot",
  "Privacy Center",
  "Recovery",
];
export default function Live({
  back,
  initialInvoice,
  initialOrders = false,
  initialMode,
}: {
  back: () => void;
  initialInvoice?: Invoice;
  initialOrders?: boolean;
  initialMode?: string;
}) {
  // Enter and leave phone checkout without remounting the unlocked session.
  const [phoneInvoice, setPhoneInvoice] = useState("");
  const payment = !!phoneInvoice || location.hash.startsWith("#pay/");
  const pilot = import.meta.env.VITE_LIVE_ONLY === "1";
  const webApp = (() => {
    try {
      const url = new URL(import.meta.env.VITE_PUBLIC_APP_URL);
      return url.protocol === "https:" && !url.username && !url.password
        ? url.origin + url.pathname
        : "";
    } catch {
      return "";
    }
  })();
  const [invoice, draft] = useState(initialInvoice),
    [quote, priced] = useState<Quote>();
  const [title, setTitle] = useState("");
  const [orderCode, focusOrder] = useState<string>();
  const [sales, orders] = useState<Sale[]>([]);
  const [state, orderState] = useState<Status>();
  const [readError, report] = useState("");
  const [now, tick] = useState(Date.now);
  const initialLink = useMemo(() => {
    try {
      return payment
        ? parseLink(phoneInvoice || location.hash.slice(5))
        : undefined;
    } catch {
      return undefined;
    }
  }, [payment, phoneInvoice]);
  const link = state?.latest ?? initialLink;
  const [standard, choose] = useState(true);
  const [publicAccount, connectPublic] = useState<PublicWallet>();
  const connected = useRef<EIP1193Provider | null>(null);
  const direct = !!link?.payTo && standard;
  const request = link?.request;
  const readVersion = useRef(0);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!initialLink) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const version = ++readVersion.current;
      try {
        const value = await service(initialLink!, "read");
        if (stopped) return;
        if (version === readVersion.current) {
          orderState(value);
          report("");
        }
        if (
          value.status === "Delivered" ||
          (value.status === "Expired" &&
            (value.canceled || !initialLink?.price))
        )
          return;
      } catch (e) {
        if (!stopped && version === readVersion.current)
          report((e as Error).message);
      }
      if (!stopped) timer = setTimeout(poll, 4000);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [initialLink]);
  const expired = link && now >= link.deadline;
  const checkout =
    state && expired && state.status === "Open"
      ? { ...state, status: "Expired" as const }
      : state;
  const [delivery, setDelivery] = useState<{
    fragment: string;
    value: string;
  }>();
  const details =
    delivery?.fragment === link?.currentFragment ? delivery?.value : undefined;
  const payable =
    !checkout?.pending &&
    (!link?.inbox || !!details) &&
    !!link &&
    !readError &&
    !checkout?.identityChanged &&
    checkout?.status === "Open";
  const [account, set] = useState<Account>(),
    [snapshot, store] = useState<Snapshot>(),
    [reg, registered] = useState<boolean>();
  const [publicBalance, showPublic] = useState<Awaited<
    ReturnType<Account["publicFunds"]>
  > | null>();
  const [balanceRevision, reloadPublic] = useState(0);
  const [busy, status] = useState(""),
    [error, fail] = useState(""),
    [hash, tx] = useState(""),
    [mode, tab] = useState(
      payment
        ? "Pay"
        : invoice
          ? "Request"
          : initialOrders
            ? "Orders"
            : initialMode || "Deposit",
    );
  const [input, change] = useState(""),
    [recipient, to] = useState(""),
    [asset, pick] = useState<keyof typeof tokens>("BNB");
  const [plan, review] = useState<{
      action: string;
      yieldDeadline?: number;
      insufficientGas?: boolean;
      paymentId?: string;
      relayDeadline?: number;
      summary: string;
      send: () => Promise<string>;
    }>(),
    [password, pass] = useState("");
  const [email, write] = useState(""),
    [code, otp] = useState(""),
    [sent, confirm] = useState(false);
  const login = useRef<Awaited<
    ReturnType<typeof import("./privy").emailLogin>
  > | null>(null);
  const pricedInvoice = mode === "Request" && invoice;
  const token =
    mode === "Pay" && link
      ? link.token
      : pricedInvoice || mode === "Redeem"
        ? "ppUSDT"
        : mode === "Deposit" || mode === "Swap"
          ? "BNB"
          : asset;
  const amount =
    mode === "Pay" && link
      ? link.amount
      : pricedInvoice
        ? quote?.shares || ""
        : input;
  const readyQuote = !!quote && quote.validUntil > now;
  const isBusiness = desk.includes(mode);
  const [book, updateBook] = useState<Book>();
  const [compose, editor] = useState<Composition>();
  const [refund, refundFor] = useState<Sale>();
  const [states, setStates] = useState<Record<string, Status>>({});
  const [synced, syncAt] = useState<number>();
  const [masked, mask] = useState(false);
  const [checked, setChecked] = useState("");
  const [baseFile, base] = useState<File>();
  const [backupFile, selectBackup] = useState<File>();
  const [backupValid, protectedBackup] = useState(false);
  const [reminded, remind] = useState("");
  const dueCount =
    book?.schedules.filter(
      (s) => !s.paused && s.next <= localDay(new Date(now)),
    ).length || 0;
  const day = localDay(new Date(now));
  useEffect(() => {
    if (
      !book?.reminders ||
      !dueCount ||
      reminded === day ||
      !("Notification" in window) ||
      Notification.permission !== "granted"
    )
      return;
    remind(day);
    try {
      new Notification("Mintshade", {
        body: "You have scheduled billing to review.",
        tag: "mintshade.billing",
      });
    } catch {}
  }, [book?.reminders, dueCount, reminded, day]);
  const track = useCallback(
    (code: string, s: Status) =>
      setStates((old) => {
        if (old[code] && old[code].updatedAt > s.updatedAt) return old;
        if (
          old[code] &&
          old[code].updatedAt === s.updatedAt &&
          old[code].status === s.status &&
          old[code].requested === s.requested &&
          old[code].pending === s.pending &&
          old[code].canceled === s.canceled
        )
          return old;
        const { payload, latest, details: _private, ...summary } = s;
        return { ...old, [code]: summary };
      }),
    [],
  );
  useEffect(() => {
    if (
      !account ||
      !(isBusiness || mode === "Copilot" || mode === "Privacy Center")
    )
      return;
    let stopped = false;
    const pending = sales.filter((s) => s.backedUp);
    async function read() {
      while (!stopped && pending.length) {
        const sale = pending.shift()!;
        try {
          const status = await service(parseLink(sale.fragment), "read", {
            sale,
          });
          if (!stopped) track(sale.code, status);
        } catch {
          if (!stopped)
            setStates((old) => {
              const copy = { ...old };
              delete copy[sale.code];
              return copy;
            });
        }
      }
    }
    for (let i = 0; i < 4; i++) void read();
    return () => {
      stopped = true;
    };
  }, [account, sales, mode, isBusiness, track]);
  useEffect(() => {
    review((current) =>
      current?.action === "Pay" && current.paymentId !== request?.paymentId
        ? undefined
        : current,
    );
  }, [request?.paymentId]);
  const preferences = {
    settle: invoice?.settle ?? book?.settle ?? "ppUSDT",
    acceptPublic: invoice?.acceptPublic ?? book?.acceptPublic ?? false,
  };
  async function convert(batch: Sale[]) {
    if (!account || !snapshot || !batch.length || readFailed)
      throw Error("Sync the merchant wallet before converting receipts.");
    const first = parseLink(batch[0].fragment);
    const deposit = first.settle === "ppUSDT";
    const ids = batch.map((s) => s.paymentId);
    if (new Set(ids).size !== ids.length || (!deposit && batch.length !== 1))
      throw Error("Review the settlement list.");
    let total = 0n;
    let commitment: string | undefined;
    for (const sale of batch) {
      const invoice = parseLink(sale.fragment);
      const current = await service(invoice, "read", { sale });
      if (
        !invoice.price ||
        invoice.settle !== first.settle ||
        !["Verified", "Delivered"].includes(current.status) ||
        Boolean(current.publicHash) !== deposit
      )
        throw Error("Receipt has changed. Reopen Treasury.");
      if (current.publicHash) {
        await verifyPublic(invoice, current.publicHash, account.ownerAddress);
        total += parseUnits(invoice.price, 18);
      } else {
        const note = matchNote(snapshot, invoice.request, account.ownerAddress);
        if (note?.status !== "ACTIVE")
          throw Error(
            "Sync the original private receipt. Only an active note can be redeemed.",
          );
        commitment = note.commitment;
        total += BigInt(note.value);
      }
    }
    const prepared = await account.prepare(
      deposit ? "Earn" : "Redeem",
      "ppUSDT",
      formatUnits(total, 18),
      account.ownerAddress,
      undefined,
      commitment,
    );
    const deadline = Date.now() + 120000;
    review({
      action: "Treasury",
      summary:
        "Convert " +
        batch.length +
        " verified receipt(s) in your own wallet. " +
        prepared.summary,
      send: async () => {
        if (Date.now() >= deadline) throw Error("Quote expired. Review again.");
        await save((b) => {
          if (ids.some((id) => b.conversions?.[id]))
            throw Error(
              "A conversion is already recorded. Check your wallet history.",
            );
          return {
            ...b,
            conversions: {
              ...b.conversions,
              ...Object.fromEntries(ids.map((id) => [id, "Review required"])),
            },
          };
        });
        const hash = await prepared.send();
        await save((b) => ({
          ...b,
          conversions: {
            ...b.conversions,
            ...Object.fromEntries(ids.map((id) => [id, hash])),
          },
        }));
        return hash;
      },
    });
  }
  async function save(fn: (b: Book) => Book) {
    if (!account) throw Error("Reconnect your wallet.");
    updateBook(await changeBook(account, fn));
    protectedBackup(false);
  }
  async function repeat(sale: Sale) {
    if (!account || !sale.invoice) return;
    const product = sale.invoice.offer;
    const file = sale.attachment
      ? await readAsset(account.orderKey, sale.attachment)
      : product.file;
    editor({
      kind: "product",
      store: sale.invoice.store,
      item: {
        product: product.product,
        asset: product.asset,
        access: product.access,
        codes: product.codes
          ? Array.from(
              new Set([
                ...product.codes.slice(1),
                ...sales.flatMap((s) =>
                  s.invoice?.offer.id === product.id &&
                  states[s.code]?.canceled &&
                  s.invoice.offer.codes?.length
                    ? [s.invoice.offer.codes[0]]
                    : [],
                ),
              ]),
            )
          : undefined,
        stock: product.stock,
        id: product.id,
        kind: "product",
        title: product.title,
        desc: product.desc,
        price: product.price,
        image: "",
        active: true,
        delivery: file || product.asset ? "File" : "Manual",
        file,
        filename: file || product.asset ? product.filename : undefined,
      },
    });
  }
  function go(next: string) {
    if (submitting.current) return;
    reset();
    focusOrder(undefined);
    expand(false);
    const target =
      (
        {
          "Private orders": "Orders",
          Wallet: "Deposit",
          Payments: "Request",
          Store: "Business",
          Activity: "Reports",
          Settings: "Recovery",
        } as Record<string, string>
      )[next] || next;
    if (target === "Withdraw") pick("BNB");
    tab([...modes, ...desk, "Pay"].includes(target) ? target : "Business");
    if (target !== "Payroll") refundFor(undefined);
    if (target !== "Recovery") {
      base(undefined);
      selectBackup(undefined);
      setChecked("");
    }
  }
  async function payout(p: Payout) {
    if (!account || !snapshot) throw Error("Sync your wallet before sending.");
    if (p.kind === "Refund") {
      const sale = sales.find((x) => x.code === p.ref);
      if (!sale) throw Error("Restore the matching order before refunding.");
      const l = parseLink(sale.fragment);
      const current = await service(l, "read", { sale });
      if (
        !["Delivered", "Verified"].includes(current.status) ||
        !matchNote(snapshot, l.request, account.ownerAddress)
      )
        throw Error("Sync and verify the original payment first.");
    }
    const prepared = await account.prepare(
      "Send",
      p.token,
      p.amount,
      p.address,
    );
    review({
      ...prepared,
      action: p.kind,
      summary: p.kind + " · " + p.name + " · " + prepared.summary,
      send: async () => {
        if ((prepared.relayDeadline ?? Infinity) - Date.now() < 10000)
          throw Error("Fee quote expired. Review again.");
        await save((b) => transition(b, p.id, "Queued", "Review required"));
        const hash = await prepared.send();
        tx(hash);
        await save((b) =>
          transition(b, p.id, "Review required", "Confirmed", hash),
        );
        return hash;
      },
    });
  }
  const [expanded, expand] = useState(false);
  const [progress, lastSync] = useState("");
  const [readFailed, setReadFailed] = useState(false);
  const submitting = useRef(false);
  useEffect(() => {
    if (error)
      document
        .querySelector(".live .error")
        ?.scrollIntoView({ block: "center" });
  }, [error]);
  function reset() {
    fail("");
    tx("");

    review(undefined);
    change("");
    to("");
    pass("");
  }
  useEffect(() => () => login.current?.destroy(), []);
  useEffect(() => {
    if ((!account && !publicAccount) || busy) return;
    const lock = () => {
      if (!document.hidden) return;
      timer = setTimeout(leave, 5 * 60 * 1000);
    };
    let timer: ReturnType<typeof setTimeout>;
    const visibility = () => {
      clearTimeout(timer);
      lock();
    };
    document.addEventListener("visibilitychange", visibility);
    lock();
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [account, publicAccount, busy]);
  async function task(label: string, fn: () => Promise<void>) {
    if (busy || submitting.current) return;
    submitting.current = true;
    fail("");
    tx("");
    status(label);
    try {
      await fn();
    } catch (e) {
      const message = (e as Error).message || "Operation failed";
      fail(message.replace(/0x[a-f\d]{40,}/gi, "[redacted]").slice(0, 210));
    } finally {
      submitting.current = false;
      status("");
    }
  }
  async function refresh(a: Account, sync = false) {
    await a.check();
    if (sync) {
      try {
        try {
          await a.session.discoverNotes();
        } catch {
          // A transient index or RPC outage is safe to retry for discovery only.
          if (!navigator.onLine) throw Error("Offline");
          await new Promise((resolve) => setTimeout(resolve, 1200));
          await a.check();
          await a.session.discoverNotes();
        }
      } catch {
        lastSync("");
        syncAt(undefined);
        setReadFailed(true);
        throw Error(
          navigator.onLine
            ? "Private note history could not be verified. Retry sync shortly. Do not repeat a deposit or payment."
            : "You are offline. Reconnect before syncing private notes.",
        );
      }
      lastSync(new Date().toLocaleTimeString());
      syncAt(Date.now());
    }
    store(await a.session.exportAccount());
    const current = await readBook(a);
    updateBook(current);
    orders(
      (await loadSales(a)).sort(
        (x, y) => (y.createdAt ?? 0) - (x.createdAt ?? 0),
      ),
    );
    try {
      registered((await a.session.prepareRegisterKeystore()).alreadyRegistered);
      if (sync) setReadFailed(false);
    } catch {
      registered(undefined);
      setReadFailed(true);
      lastSync("");
      syncAt(undefined);
    }
  }
  async function connect(provider?: EIP1193Provider) {
    if (!provider)
      throw Error(
        "No injected wallet detected. Open Mintshade in a BNB wallet browser or use a browser with a wallet extension.",
      );
    if (!window.isSecureContext)
      throw Error("A secure HTTPS origin or localhost is required.");
    if (direct) {
      connectPublic(await publicWallet(provider));
      connected.current = provider;
      return;
    }
    const a = await unlock(provider);
    connected.current = provider;
    set(a);
    await refresh(a);
  }
  async function prepare() {
    // Serialise issuance across same-origin tabs. Reservations are independently atomic in SQLite.
    return mode === "Request" && navigator.locks
      ? navigator.locks.request("mintshade-issue", prepareChecked)
      : prepareChecked();
  }
  async function prepareChecked() {
    if (!account) return;
    if (mode === "Pay" && !request) throw Error("Invalid payment request.");
    if (mode === "Request") {
      if (!hosted)
        throw Error("Open the hosted web app to create a shared invoice.");
      if (
        !invoice?.renewCode &&
        invoice?.offer.due &&
        invoice.offer.due < localDay()
      )
        throw Error("The invoice due date has passed.");
      if (invoice && !readyQuote) throw Error("Refresh the expired quote.");
      if (invoice?.offer.kind === "invoice") {
        const prior = (await loadSales(account)).filter(
          (s) => s.invoice?.offer.id === invoice.offer.id,
        );
        for (const sale of prior) {
          const previous = parseLink(sale.fragment);
          if (
            sale.backedUp
              ? (await service(previous, "read", { sale })).status !== "Expired"
              : previous.deadline > Date.now()
          )
            throw Error(
              "An order already exists for this invoice. Check Orders before reissuing.",
            );
        }
      }
      const key = invoice?.offer.scheduleId;
      if (key && !invoice?.renewCode) {
        const records = await loadSales(account);
        if (records.some((s) => s.invoice?.offer.scheduleId === key))
          throw Error("Already issued for this schedule. Check Orders.");
        if (
          !book?.schedules.some((s) => !s.paused && s.id + "." + s.next === key)
        )
          throw Error("This schedule changed. Refresh billing first.");
      }
      await issue(account, {
        title: invoice?.offer.title || title,
        token: tokens[token],
        amount,
        invoice:
          invoice && !invoice.renewCode
            ? { ...invoice, ...preferences }
            : invoice,
        canceled: new Set(
          Object.keys(states).filter((k) => states[k].canceled),
        ),
        progress: status,
        quote: invoice ? quote : undefined,
      });
      if (key && !invoice?.renewCode)
        await save((b) => ({
          ...b,
          schedules: b.schedules.map((s) =>
            s.id + "." + s.next === key ? { ...s, next: advance(s) } : s,
          ),
        }));
      protectedBackup(false);
      draft(undefined);
      priced(undefined);
      setTitle("");
      reset();
      tab("Orders");
      await refresh(account);
      return;
    }
    if (mode === "Pay") {
      if (!link || !payable || (await service(link, "read")).status !== "Open")
        throw Error(
          "This order cannot accept another payment. Check its status.",
        );
    }
    const prepared = await account.prepare(
      mode,
      token,
      amount,
      recipient,
      mode === "Pay" ? request : undefined,
    );
    review({
      ...prepared,
      action: mode,
      yieldDeadline: earning ? Date.now() + 120_000 : undefined,
      paymentId: mode === "Pay" ? request?.paymentId : undefined,
    });
  }
  async function download(secret: string, baseRaw?: string) {
    if (!account) throw Error("Reconnect your wallet.");
    const json = await makeBackup(account, secret, baseRaw);
    const result = await verifyBackup(account, json, secret, baseRaw);
    setChecked(
      "Backup verified before download · " +
        result.orders +
        " orders · " +
        result.attachments +
        " files",
    );
    protectedBackup(true);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([json], { type: "application/json" }),
    );
    a.download = "mintshade-sealed-" + Date.now() + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async function publish(sale: Sale, secret: string) {
    if (!account || busy || submitting.current) return;
    submitting.current = true;
    status("Protecting order");
    try {
      await account.check();
      const current = (await loadSales(account)).find(
        (x) => x.code === sale.code,
      );
      if (current?.paymentId !== sale.paymentId)
        throw Error("The request changed in another tab. Reopen Orders.");
      const order = parseLink(sale.fragment);
      if (order.deadline <= Date.now())
        throw Error("Request expired. Refresh the quote.");
      const ready = { ...current, backedUp: true };
      await saveSale(account, ready);
      try {
        await download(secret);
        const created = await service(order, "create", {
          sale: ready,
          progress: (p) => status("Uploading encrypted file · " + p + "%"),
        });
        if (created.pending)
          throw Error("Upload incomplete. Retry backup and share.");
      } catch (e) {
        await saveSale(account, current);
        protectedBackup(false);
        throw e;
      }
      orders((old) => old.map((x) => (x.code === ready.code ? ready : x)));
    } finally {
      submitting.current = false;
      status("");
    }
  }
  async function confirmPlan() {
    if (!plan || !account) return;
    await account.check();
    if (
      plan.yieldDeadline &&
      (plan.action !== mode || Date.now() >= plan.yieldDeadline)
    )
      throw Error("Review a fresh Earn quote before confirming.");
    if (plan.action === "Pay") {
      if (
        !link ||
        !payable ||
        direct ||
        plan.paymentId !== link.request.paymentId ||
        Date.now() >= link.deadline ||
        location.hash !== "#pay/" + link.fragment
      )
        throw Error("Order changed or expired. Review the latest invoice.");
      if (
        Math.min(plan.relayDeadline ?? Infinity, link.deadline) - Date.now() <
        15000
      )
        throw Error("Quote about to expire. Review again before submitting.");
      const attempt = id();
      const lock = await service(link, "reserve", { attempt, details });
      ++readVersion.current;
      orderState(lock);
      if (lock.status !== "Reserved")
        throw Error("This invoice is no longer available.");
      try {
        const hash = await plan.send();
        tx(hash);
        await rememberSubmission(link, hash);
        const updated = await service(link, "submit", { attempt });
        ++readVersion.current;
        orderState(updated);
      } catch (e) {
        throw Error(
          "Attempt locked. Do not pay again. Ask the merchant to sync. " +
            (e as Error).message,
        );
      }
    } else tx(await plan.send());
    protectedBackup(false);
    change("");
    await refresh(account);
  }
  function leave() {
    const device = phone();
    if (device) {
      // The native shell can destroy the WebView immediately on signedOut.
      // Start provider logout and drop only its local session before then.
      login.current?.destroy();
      login.current = null;
      try {
        for (const key of Object.keys(localStorage))
          if (key.startsWith("mintshade.login:")) localStorage.removeItem(key);
      } catch {
        // Still close the wallet if the OS has disabled web storage.
      }
      device.publish({ kind: "signedOut" });
    }
    history.replaceState(null, "", location.pathname + location.search);
    back();
  }
  const notes =
    snapshot?.notes.filter(
      (n) => n.isOwned && n.status !== "SPENT" && n.status !== "EXITED",
    ) || [];
  const balanceOf = (token: string) =>
    notes
      .filter(
        (n) =>
          n.status === "ACTIVE" &&
          n.tokenId.toLowerCase() === token.toLowerCase(),
      )
      .reduce((sum, n) => sum + BigInt(n.value), 0n);
  const shares = balanceOf(share);
  const walletView =
    !payment &&
    (mode === "Copilot" ||
      mode === "Business" ||
      mode === "Treasury" ||
      mode === "Reports" ||
      mode === "Redeem" ||
      walletItems.some(([key]) => key === mode));
  useEffect(() => {
    if (!walletView || !account?.publicFunds) return;
    let active = true;
    showPublic(undefined);
    account
      .publicFunds()
      .then((data) => {
        if (active) showPublic(data);
      })
      .catch(() => {
        if (active) showPublic(null);
      });
    return () => {
      active = false;
    };
  }, [account, walletView, mode, snapshot, balanceRevision]);
  const publicText = publicBalance
    ? {
        usdt: display(publicBalance.usdt, 8),
        bnb: display(publicBalance.bnb, 12),
      }
    : undefined;
  useMobileSession(
    () => {
      if (!account) return;
      const rows = sales
        .flatMap((sale) => {
          const state = states[sale.code];
          if (!state) return [];
          return [
            {
              key: sale.code.slice(0, 8).toUpperCase(),
              status: state.canceled ? "Canceled" : state.status,
              amount: masked
                ? ""
                : (sale.invoice?.offer.price.toFixed(2) ?? ""),
            },
          ];
        })
        .slice(0, 49);
      if (/^0x[0-9a-f]{64}$/i.test(hash))
        rows.unshift({ key: hash, status: "Broadcast", amount: "" });
      return {
        kind: "wallet",
        address: account.ownerAddress,
        hidden: masked,
        busy:
          !!busy ||
          !!plan ||
          !!compose ||
          !!document.querySelector("dialog[open]"),
        usdt: !masked && publicBalance ? format(publicBalance.usdt) : "",
        gas: !masked && publicBalance ? format(publicBalance.bnb) : "",
        privateUsd:
          !masked && !readFailed && (progress || shares > 0n)
            ? format(shares)
            : "",
        rows,
      };
    },
    (action, url) => {
      const client = phone();
      if (!client) return;
      const reject = () => client.publish({ kind: "unavailable" });
      if (
        submitting.current ||
        busy ||
        plan ||
        compose ||
        document.querySelector("dialog[open]")
      )
        return reject();
      if (action === "Checkout" || action === "CloseCheckout") {
        const open = action === "Checkout";
        if (
          open === !!phoneInvoice ||
          (open && (invoice || (sent && !connected.current) || payment))
        )
          return reject();
        let fragment = "";
        if (open) {
          if (
            typeof url !== "string" ||
            url.length > 12100 ||
            !/^https:\/\/mintshade\.vercel\.app\/(?:index\.html)?#pay\/[a-zA-Z0-9_./?=&%+~*-]+$/.test(
              url,
            ) ||
            /\s/.test(url)
          )
            return client.publish({ kind: "invalid" });
          fragment = url.split("#pay/")[1];
          try {
            parseLink(fragment);
          } catch {
            return client.publish({ kind: "invalid" });
          }
        }
        // Keep the original hash intact for both payment confirmation guards.
        // Changing location.hash directly would tear down the Privy provider.
        readVersion.current++;
        history.replaceState(null, "", open ? "/#pay/" + fragment : "/");
        setDelivery(undefined);
        setPhoneInvoice(fragment);
        orderState(undefined);
        report("");
        choose(true);
        tick(Date.now());
        go(open ? "Pay" : "Business");
        reloadPublic((n) => n + 1);
        client.publish({ kind: open ? "opened" : "closed" });
        return;
      }
      if (action === "Logout") {
        leave();
        return;
      }
      if (!account || payment) return reject();
      if (action === "Mask" || action === "Unmask") {
        if (action === "Mask" && (mode === "Earn" || mode === "Redeem"))
          reset();
        mask(action === "Mask");
        return;
      }
      if (action === "Invoice") {
        go("Orders");
        editor({ kind: "invoice" });
        return;
      }
      if (action === "Sync") {
        go("Deposit");
        void task("Syncing notes", () => refresh(account, true));
        return;
      }
      const target =
        action === "Overview"
          ? "Business"
          : action === "Backup & recovery"
            ? "Recovery"
            : action;
      if (![...modes, ...desk].includes(target)) return reject();
      go(target);
    },
  );
  const insights = {
    context: {
      balances: {
        USDT: 0,
        BNB: Number(format(balanceOf(native))),
        ppUSDT: Number(format(shares)),
      },
      live: true,
      publicWallet: masked ? undefined : publicText,
      shareWei: shares.toString(),
      hide: masked,
      backupVerified: backupValid,
      privateOrders: sales.length,
      lastSync: synced,
      registered: reg,
      pendingInvoices: sales.filter((s) =>
        ["Open", "Reserved", "Submitted"].includes(states[s.code]?.status),
      ).length,
      orders: sales
        .filter((s) => s.invoice && states[s.code])
        .map((s) => ({
          price: s.invoice!.offer.price,
          time: states[s.code].updatedAt,
          status: states[s.code].status,
        })),
    },
    onNavigate: go,
    onInvoice: (draft: Draft) => editor({ kind: "invoice", draft }),
    onProduct: (draft: Draft) => editor({ kind: "product", draft }),
    onRecovery: () => go("Recovery"),
    onToggleMask: () => mask(!masked),
  };
  const standalone = !account && !payment && !invoice;
  const earning = mode === "Earn" || mode === "Redeem";
  const walletMode = earning ? "Earn" : mode;
  const walletPage =
    !pricedInvoice &&
    (walletItems.some(([key]) => walletMode === key) || mode === "Pay");
  const focusedPay = !!link?.payTo && mode === "Pay";
  const showBalances = expanded || (walletPage && !earning && !focusedPay);
  const exitButton =
    pilot && !account && !payment ? (
      <button
        disabled={!!busy}
        onClick={() => {
          location.hash = "team";
        }}
      >
        <UsersRound />
        Team console
      </button>
    ) : (
      <button disabled={!!busy} onClick={leave}>
        <ArrowLeft />
        {account || publicAccount
          ? "Lock & exit"
          : pilot
            ? "Back to wallet"
            : "Back to demo"}
      </button>
    );
  const messages = (
    <>
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {busy && (
        <div className="note">
          <RefreshCw className="spin" />
          {busy}…
        </div>
      )}
      {hash && (
        <a
          href={"https://bscscan.com/tx/" + hash}
          target="_blank"
          rel="noreferrer"
        >
          View transaction on BscScan <ExternalLink />
        </a>
      )}
    </>
  );
  const signin = (
    <div className="sign-in">
      <div className="sign-heading">
        {standalone && (
          <div className="sign-symbol">
            <LockKeyhole />
          </div>
        )}
        <h2>
          {request
            ? direct
              ? "Connect to pay"
              : "Pay " + amount + " " + token
            : sent
              ? "Check your email"
              : invoice
                ? "Connect to continue"
                : "Sign in to Mintshade"}
        </h2>
        <p>
          {sent ? (
            <>
              Enter the code sent to <strong>{email}</strong>.
            </>
          ) : import.meta.env.VITE_PRIVY_APP_ID ? (
            "Use your email or connect a browser wallet."
          ) : direct ? (
            "Use a BNB Smart Chain wallet."
          ) : (
            "Connect a wallet to access your private account."
          )}
        </p>
      </div>
      {standalone && messages}
      {!hosted && (
        <div className="note">
          Shared invoices, backup downloads and hosted checkout require the
          secure website. Use a wallet browser for external wallets.
        </div>
      )}
      {import.meta.env.VITE_PRIVY_APP_ID && (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || !email.trim() || (sent && !code.trim())) return;
              task(sent ? "Verifying code" : "Sending code", async () => {
                if (!sent) {
                  login.current = await (
                    await loadBeforeUnlock("email", () => import("./privy"))
                  ).emailLogin(email.trim());
                  confirm(true);
                } else {
                  const provider = await login.current!.verify(code);
                  otp("");
                  await connect(provider);
                }
              });
            }}
          >
            {sent ? (
              <Field name="Verification code">
                <input
                  required
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={12}
                  placeholder="Enter your code"
                  value={code}
                  disabled={!!busy}
                  onChange={(e) => otp(e.target.value)}
                />
              </Field>
            ) : (
              <Field name="Email address">
                <div className="mail-input">
                  <Mail />
                  <input
                    required
                    placeholder="you@company.com"
                    type="email"
                    autoComplete="email"
                    value={email}
                    disabled={!!busy}
                    onChange={(e) => write(e.target.value)}
                  />
                </div>
              </Field>
            )}
            <button
              className="primary"
              disabled={!!busy || (sent && !code.trim())}
            >
              {sent ? "Verify & open embedded wallet" : "Email sign-in code"}
              <ArrowRight />
            </button>
          </form>
          {sent && (
            <button
              className="link"
              disabled={!!busy}
              onClick={() => {
                login.current?.destroy();
                login.current = null;
                otp("");
                confirm(false);
                fail("");
              }}
            >
              Change email or resend code
            </button>
          )}
          <div className="method-rule">or</div>
        </>
      )}
      <button
        disabled={!!busy}
        className="connect-external"
        onClick={() =>
          task("Connecting wallet", () =>
            connect(
              (window as Window & { ethereum?: EIP1193Provider }).ethereum,
            ),
          )
        }
      >
        <Wallet />
        Connect browser wallet
      </button>
      {!hosted && webApp && (
        <a className="button" href={webApp} rel="noreferrer">
          Open secure web checkout
        </a>
      )}
      <details className="signature-info">
        <summary>
          <ShieldCheck />
          How wallet sign-in works
          <ChevronDown />
        </summary>
        <p>
          {direct ? (
            "Standard checkout reads your wallet address and simulates the transfer. You confirm in your wallet. No private registration is required."
          ) : (
            <>
              Mintshade derives local encryption keys from your signature. First
              use needs two matching signatures. Use a fresh, unrotated wallet
              with repeatable signatures. Signing costs no gas. Keep a backup
              and verify every prompt.
            </>
          )}
        </p>
        {import.meta.env.VITE_PRIVY_APP_ID && (
          <p>
            Email sign-in uses a Privy embedded wallet. Use the same email to
            return to it. Reloading the page or opening a new checkout requires
            signing in again.
          </p>
        )}
      </details>
      <small className="sign-warning">
        Experimental mainnet · Real funds. Never share your code or signature.
      </small>
    </div>
  );
  if (standalone) return <Welcome action={exitButton}>{signin}</Welcome>;
  const registerButton = account && reg === false && (
    <button
      disabled={!!busy}
      onClick={() =>
        task("Estimating registration gas", async () => {
          const quote = await account.registrationCost();
          const short = quote.balance < quote.cost;
          review({
            action: "Register",
            insufficientGas: short,
            summary:
              "Complete BNB Chain registration with " +
              quote.count +
              " public transaction" +
              (quote.count === 1 ? "" : "s") +
              ". Estimated gas · " +
              formatUnits(quote.cost, 18) +
              " BNB. Actual gas may vary. This does not pay a request." +
              (short ? " Add BNB before registering." : ""),
            send: async () => {
              const receipts = await account.session.registerKeystore();
              if (receipts.some((r) => !r.status))
                throw Error(
                  "Registration incomplete. Sync and retry the missing step.",
                );
              return receipts.at(-1)?.txHash ?? "";
            },
          });
        })
      }
    >
      Register wallet
    </button>
  );
  const content = (
    <>
      {messages}
      {payment && !request && (
        <p className="error">
          Invalid payment link. Ask the seller for a new request.
        </p>
      )}
      {link && <BuyerOrder link={link} state={checkout} error={readError} />}
      {link?.inbox &&
        !checkout?.identityChanged &&
        !readError &&
        checkout?.status === "Open" && (
          <DetailsForm
            key={link.currentFragment}
            physical={link.product === "physical"}
            disabled={!!busy || !!plan}
            onChange={(value) =>
              setDelivery({ fragment: link.currentFragment, value })
            }
          />
        )}
      {invoice && !account && (
        <section className="panel stack">
          <h2>{invoice.offer.title}</h2>
          <Line
            label={invoice.store}
            value={invoice.offer.price.toFixed(2) + " USDT"}
          />
          <p>
            Connect your wallet to quote the invoice. Creating a request costs
            no gas.
          </p>
        </section>
      )}
      {link?.payTo && payable && (
        <section className="panel stack pay-choice">
          <h2>Pay with</h2>
          <Options
            standard={standard}
            disabled={!!busy}
            choose={(v) => {
              go("Pay");
              choose(v);
            }}
          />
          <small>
            {direct
              ? "Send USDT directly. Both addresses and the amount are public. BNB gas applies."
              : "Spend screened ppUSDT through a relay. Your source wallet and amount are shielded on-chain. Relay fees apply."}
          </small>
        </section>
      )}
      {direct || !account ? (
        payment && !payable ? null : direct && publicAccount && link ? (
          <StandardPayment
            key={link.currentFragment}
            details={details}
            link={link}
            wallet={publicAccount}
            busy={!!busy}
            task={task}
            update={(value) => {
              readVersion.current++;
              orderState(value);
            }}
          />
        ) : connected.current ? (
          <button
            className="primary"
            disabled={!!busy}
            onClick={() =>
              task("Connecting wallet", () => connect(connected.current!))
            }
          >
            {direct ? "Use connected wallet" : "Unlock private balance"}
          </button>
        ) : (
          signin
        )
      ) : (
        <>
          {(!payment || payable || !state) && (
            <>
              {readFailed && (
                <div className="note stack" role="alert">
                  Private balance unavailable. Sync again before spending. This
                  check costs no gas.
                  <button
                    disabled={!!busy}
                    onClick={() =>
                      task("Syncing notes", () => refresh(account, true))
                    }
                  >
                    Retry sync
                  </button>
                </div>
              )}

              {walletView && (
                <section
                  className="public-funds"
                  aria-label="Public wallet balances"
                >
                  <div>
                    <strong>Public wallet</strong>
                    <small>
                      {publicBalance
                        ? "BNB Chain · " +
                          publicBalance.blockNumber.toLocaleString()
                        : publicBalance === null
                          ? "Balances unavailable"
                          : "Checking balances…"}
                    </small>
                  </div>
                  <div>
                    <small>Available USDT</small>
                    <strong>
                      {masked
                        ? "••••"
                        : publicText
                          ? publicText.usdt + " USDT"
                          : "—"}
                    </strong>
                  </div>
                  <div>
                    <small>Gas balance</small>
                    <strong>
                      {masked
                        ? "••••"
                        : publicText
                          ? publicText.bnb + " BNB"
                          : "—"}
                    </strong>
                  </div>
                  <button
                    type="button"
                    aria-label="Refresh public balances"
                    disabled={!!busy || publicBalance === undefined}
                    onClick={() => reloadPublic((n) => n + 1)}
                  >
                    <RefreshCw />
                  </button>
                </section>
              )}
              <div
                className={
                  "desk-layout" +
                  (earning
                    ? " earning-layout"
                    : walletPage
                      ? " with-funds"
                      : pricedInvoice
                        ? " invoice-review"
                        : "")
                }
              >
                {showBalances && (
                  <section className="panel stack funding-panel">
                    <div className="between">
                      <h2>
                        <Wallet />
                        Connected wallet
                      </h2>
                      {!payment && !walletPage && (
                        <button className="link" onClick={() => expand(false)}>
                          Hide details
                        </button>
                      )}
                    </div>
                    {!masked ? (
                      <CopyBox value={account.ownerAddress} />
                    ) : (
                      <small>Wallet address hidden</small>
                    )}
                    <Line
                      label="Keystore"
                      value={
                        reg === undefined
                          ? "Not checked"
                          : reg
                            ? "Registered"
                            : "Registration required"
                      }
                    />
                    {Object.entries(tokens).map(([name, address]) => {
                      const amounts = notes
                        .filter(
                          (n) =>
                            n.status === "ACTIVE" &&
                            n.tokenId.toLowerCase() === address.toLowerCase(),
                        )
                        .map((n) => BigInt(n.value));
                      const largest = amounts.reduce(
                        (a, b) => (a > b ? a : b),
                        0n,
                      );
                      return (
                        <div key={name} className="funding-row">
                          <Line
                            label={"Active " + name}
                            value={
                              masked
                                ? "••••"
                                : readFailed
                                  ? "Unavailable"
                                  : !progress && !amounts.length
                                    ? "Sync to check"
                                    : format(
                                        amounts.reduce((a, b) => a + b, 0n),
                                      )
                            }
                          />
                          <Line
                            label="Single-payment limit before fees"
                            value={
                              masked
                                ? "••••"
                                : readFailed
                                  ? "Unavailable"
                                  : !progress && !amounts.length
                                    ? "Sync to check"
                                    : format(largest) + " " + name
                            }
                          />
                        </div>
                      );
                    })}
                    <small>
                      One note must cover payment and fees. Review the final
                      total before confirming.
                    </small>
                    <p>
                      Balances reflect local notes. Sync after each incoming
                      payment. Deposits must pass screening before you can spend
                      them.
                    </p>
                    <div className="buttons">
                      <button
                        disabled={!!busy}
                        onClick={() =>
                          task("Syncing notes", () => refresh(account, true))
                        }
                      >
                        <RefreshCw />
                        Sync notes
                      </button>
                      {!earning && registerButton}
                    </div>
                  </section>
                )}
                <section
                  className={
                    "panel stack action-panel" +
                    (earning
                      ? " earn-body"
                      : mode === "Business"
                        ? " overview-body"
                        : "")
                  }
                >
                  {pricedInvoice && (
                    <ol className="invoice-steps">
                      <li>
                        <ReceiptText />
                        Details
                      </li>
                      <li aria-current="step">
                        <RefreshCw />
                        Live quote
                      </li>
                      <li>
                        <LockKeyhole />
                        Back up &amp; share
                      </li>
                    </ol>
                  )}
                  {focusedPay && account && (
                    <div className="stack">
                      <Line
                        label={
                          reg ? "Registered · Private USDT" : "Private USDT"
                        }
                        value={
                          masked ? "••••" : formatUnits(shares, 18) + " ppUSDT"
                        }
                      />
                      <div className="buttons">
                        <button
                          disabled={!!busy}
                          onClick={() =>
                            task("Syncing notes", () => refresh(account, true))
                          }
                        >
                          <RefreshCw />
                          Sync notes
                        </button>
                        {registerButton}
                        {reg && (
                          <button disabled={!!busy} onClick={() => go("Earn")}>
                            Add USDT
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {!focusedPay && (walletPage || payment) && (
                    <WalletActions
                      mode={walletMode}
                      busy={!!busy}
                      go={go}
                      pay={!!request}
                    />
                  )}
                  {earning ? (
                    <Earn
                      redeem={mode === "Redeem"}
                      go={go}
                      busy={!!busy}
                      masked={masked}
                      address={account.ownerAddress}
                      registered={reg}
                      registerButton={registerButton}
                      synced={synced}
                      readFailed={readFailed}
                      now={now}
                      notes={notes}
                      sync={() =>
                        task("Syncing notes", () => refresh(account, true))
                      }
                      amount={input}
                      change={change}
                      recipient={recipient}
                      to={to}
                      onReview={() => task("Preparing operation", prepare)}
                    />
                  ) : mode === "Copilot" ? (
                    <Copilot {...insights} />
                  ) : mode === "Privacy Center" ? (
                    <PrivacyCenter {...insights} />
                  ) : isBusiness ? (
                    book ? (
                      <Business
                        openOrder={(code) => {
                          go("Orders");
                          focusOrder(code);
                        }}
                        book={book}
                        repeat={(s) =>
                          task("Loading private product", () => repeat(s))
                        }
                        save={save}
                        sales={sales}
                        states={states}
                        convert={(batch) =>
                          task("Checking receipts", () => convert(batch))
                        }
                        busy={!!busy}
                        page={mode}
                        go={go}
                        compose={editor}
                        balance={shares}
                        hide={masked}
                        prepare={(p) =>
                          task("Preparing transfer", () => payout(p))
                        }
                        refund={refund}
                        closeRefund={() => refundFor(undefined)}
                      />
                    ) : (
                      <p>
                        Reopen the wallet to load encrypted business records.
                      </p>
                    )
                  ) : mode === "Orders" ? (
                    <>
                      <div className="between wrap">
                        <h2>
                          <ReceiptText />
                          Private orders
                        </h2>
                        <button
                          className="primary"
                          disabled={!!busy}
                          onClick={() => editor({ kind: "invoice" })}
                        >
                          <Plus />
                          New private invoice
                        </button>
                      </div>
                      <p>
                        Sync to check payments on BNB Chain. Files release
                        automatically after verification. Confirm other
                        deliveries manually.
                      </p>
                      <button
                        disabled={!!busy}
                        onClick={() =>
                          task("Checking payments", () =>
                            refresh(account, true),
                          )
                        }
                      >
                        <RefreshCw />
                        Sync & verify payments
                      </button>
                      {progress && (
                        <small role="status">
                          Notes synced at {progress}. Check each order below for
                          verification.
                        </small>
                      )}
                      {!sales.length && (
                        <p>
                          No orders on this device. Restore a backup or create a
                          request.
                        </p>
                      )}
                      {snapshot && (
                        <OrderQueue
                          masked={masked}
                          initialCode={orderCode}
                          sales={sales}
                          onStatus={track}
                          refund={(s) => {
                            go("Payroll");
                            refundFor(s);
                          }}
                          account={account}
                          snapshot={snapshot}
                          busy={!!busy}
                          backup={publish}
                          reissue={(inv) => {
                            draft(inv);
                            priced(undefined);
                            reset();
                            tab("Request");
                          }}
                        />
                      )}
                    </>
                  ) : mode === "Recovery" ? (
                    <>
                      <p>
                        Check the latest payout history before using a restored
                        wallet. Older backups may miss recent transfers and
                        refunds. Restore with the same wallet and password.
                        Wallet recovery alone may not recover payment requests.
                      </p>
                      <p>
                        Includes encrypted order files, merchant identity,
                        contacts, schedules, payouts and team access. Use 14 or
                        more characters. Keep a full backup before creating
                        incremental backups.
                      </p>
                      <Field name="Base full backup (optional)">
                        <input
                          type="file"
                          accept=".json"
                          disabled={!!busy}
                          onChange={(e) => base(e.target.files?.[0])}
                        />
                      </Field>
                      <Field name="Backup password">
                        <input
                          type="password"
                          value={password}
                          onChange={(e) => pass(e.target.value)}
                        />
                      </Field>
                      <button
                        disabled={!!busy}
                        onClick={() =>
                          task("Encrypting backup", async () => {
                            await download(password, await baseFile?.text());
                            pass("");
                          })
                        }
                      >
                        <Download />
                        Download encrypted backup
                      </button>
                      <Field name="Restore encrypted backup">
                        <input
                          type="file"
                          accept=".json"
                          disabled={!!busy}
                          onChange={(e) => {
                            selectBackup(e.target.files?.[0]);
                            setChecked("");
                          }}
                        />
                      </Field>
                      <div className="buttons">
                        <button
                          disabled={!backupFile || !!busy}
                          onClick={() =>
                            task("Checking backup", async () => {
                              const r = await verifyBackup(
                                account,
                                await backupFile!.text(),
                                password,
                                await baseFile?.text(),
                              );
                              setChecked(
                                "Valid " +
                                  (r.incremental ? "incremental" : "full") +
                                  " backup · " +
                                  r.orders +
                                  " orders · " +
                                  r.attachments +
                                  " files",
                              );
                              protectedBackup(true);
                            })
                          }
                        >
                          Check backup
                        </button>
                        <button
                          disabled={!backupFile || !!busy}
                          onClick={() =>
                            task("Restoring", async () => {
                              await restoreBackup(
                                account,
                                await backupFile!.text(),
                                password,
                                await baseFile?.text(),
                              );
                              pass("");
                              await refresh(account);
                              setChecked(
                                "Backup restored. Sync notes before spending.",
                              );
                              protectedBackup(true);
                            })
                          }
                        >
                          Restore on clean wallet
                        </button>
                      </div>
                      {checked && (
                        <div className="note" role="status">
                          {checked}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <p>
                        {
                          (
                            {
                              Deposit:
                                "A BNB deposit is public. Its sender and amount are visible. Minimum 0.02 BNB. Gas applies.",
                              Request:
                                "Share privately. A request discloses its asset, amount and matching tag. Back up your account before sharing.",
                              Pay: "Verify the request with the intended merchant before sending. A relayed transfer needs an active shielded note.",
                              Withdraw:
                                "The recipient and amount will be public. Withdrawing ppUSDT delivers shares.",
                              Swap: "Swap shielded BNB into public USDT through the relayer. Recipient and output are visible.",
                              Send: "Send a private, relayed transfer to a registered pool account.",
                            } as Record<string, string>
                          )[mode]
                        }
                      </p>
                      {mode === "Request" && !invoice && (
                        <div className="buttons">
                          <button
                            disabled={!!busy}
                            onClick={() => editor({ kind: "invoice" })}
                          >
                            New private invoice
                          </button>
                          <button
                            disabled={!!busy}
                            onClick={() => go("Copilot")}
                          >
                            Draft with Copilot
                          </button>
                        </div>
                      )}
                      {pricedInvoice && (
                        <div className="stack order-card">
                          <div className="invoice-amounts">
                            <h2>{pricedInvoice.offer.title}</h2>
                            <Line
                              label={pricedInvoice.store}
                              value={
                                pricedInvoice.offer.price.toFixed(2) + " USDT"
                              }
                            />
                            <Line
                              label="Delivery"
                              value={
                                pricedInvoice.offer.product
                                  ? labels[pricedInvoice.offer.product]
                                  : pricedInvoice.offer.upload ||
                                      pricedInvoice.offer.asset ||
                                      pricedInvoice.offer.file ||
                                      sales.find(
                                        (s) =>
                                          s.code === pricedInvoice.renewCode,
                                      )?.attachment
                                    ? "Encrypted file"
                                    : "Manual"
                              }
                            />
                            {pricedInvoice.offer.due && (
                              <Line
                                label="Due"
                                value={pricedInvoice.offer.due}
                              />
                            )}
                            {pricedInvoice.offer.internalNote && (
                              <small>
                                Merchant only ·{" "}
                                {pricedInvoice.offer.internalNote}
                              </small>
                            )}
                            <button
                              disabled={!!busy}
                              className="link"
                              onClick={() => {
                                draft(undefined);
                                priced(undefined);
                                reset();
                              }}
                            >
                              Discard draft
                            </button>
                          </div>
                          {pricedInvoice.renewCode ? (
                            <small>
                              Payment options are fixed for this invoice.
                            </small>
                          ) : (
                            <Methods
                              value={preferences}
                              disabled={!!busy}
                              onChange={(v) =>
                                draft({ ...pricedInvoice, ...v })
                              }
                            />
                          )}
                          <p>
                            Private USDT uses yield-bearing ppUSDT shares. Get
                            the current share quote before issuing.
                          </p>
                          {quote && (
                            <>
                              <Line
                                label="Share amount"
                                value={quote.shares + " ppUSDT"}
                              />
                              <small>
                                BNB block {quote.block} ·{" "}
                                {readyQuote
                                  ? "Valid until " +
                                    new Date(
                                      quote.validUntil,
                                    ).toLocaleTimeString()
                                  : "Expired"}
                              </small>
                            </>
                          )}
                          <button
                            className={!readyQuote ? "primary" : ""}
                            disabled={!!busy}
                            onClick={() =>
                              task("Quoting on BNB Chain", async () =>
                                priced(
                                  await quoteInvoice(
                                    pricedInvoice.offer.price.toFixed(2),
                                  ),
                                ),
                              )
                            }
                          >
                            {quote ? "Refresh quote" : "Get live quote"}
                          </button>
                        </div>
                      )}
                      {mode === "Request" && !invoice && (
                        <>
                          <Field name="Product or invoice title (optional)">
                            <input
                              maxLength={80}
                              value={title}
                              onChange={(e) => {
                                setTitle(e.target.value);
                              }}
                              placeholder="Design services"
                            />
                          </Field>
                          <small>
                            The title is visible to the link holder and stored
                            locally. One request per sale. Confirm delivery
                            manually after syncing notes.
                          </small>
                        </>
                      )}
                      {!pricedInvoice &&
                        ["Send", "Request", "Withdraw"].includes(mode) && (
                          <Field name="Asset">
                            <select
                              aria-label="Asset"
                              value={asset}
                              onChange={(e) => {
                                pick(e.target.value as keyof typeof tokens);
                              }}
                            >
                              <option>BNB</option>
                              <option value="ppUSDT">
                                {mode === "Withdraw"
                                  ? "ppUSDT shares · Advanced"
                                  : "ppUSDT"}
                              </option>
                            </select>
                          </Field>
                        )}
                      {mode === "Withdraw" && asset === "ppUSDT" && (
                        <div className="note stack">
                          This sends ppUSDT shares to a public address. A wallet
                          that accepts USDT may not accept shares.
                          <button
                            disabled={!!busy}
                            onClick={() => go("Redeem")}
                          >
                            Redeem to USDT
                          </button>
                        </div>
                      )}
                      {["Send", "Swap", "Withdraw"].includes(mode) && (
                        <Field name="Recipient on BNB Chain">
                          <input
                            value={recipient}
                            onChange={(e) => to(e.target.value)}
                            placeholder="0x…"
                          />
                        </Field>
                      )}
                      {focusedPay && (
                        <Line
                          label="Private payment"
                          value={amount + " ppUSDT"}
                        />
                      )}
                      {!pricedInvoice && !focusedPay && (
                        <Field name={"Amount · " + token}>
                          <input
                            value={amount}
                            disabled={mode === "Pay"}
                            inputMode="decimal"
                            onChange={(e) => {
                              change(e.target.value);
                            }}
                            placeholder="0.00"
                          />
                        </Field>
                      )}
                      {mode === "Pay" && payable && reg === false && (
                        <p className="note">
                          Register first. Registration uses public transactions
                          and does not pay this invoice.
                        </p>
                      )}
                      {mode === "Pay" &&
                        payable &&
                        reg === true &&
                        !notes.some(
                          (n) =>
                            n.status === "ACTIVE" &&
                            n.tokenId.toLowerCase() ===
                              tokens[token].toLowerCase() &&
                            BigInt(n.value) > parseUnits(amount, 18),
                        ) && (
                          <div className="note">
                            Sync notes first. You need one screened note for the
                            amount plus fees.{" "}
                            {token === "ppUSDT"
                              ? "Use Earn to fund ppUSDT with public USDT."
                              : "Use Deposit to fund BNB."}{" "}
                            Screening can take longer than the quote. Request a
                            fresh invoice if needed.
                          </div>
                        )}
                      {(mode !== "Pay" || payable) &&
                      (!pricedInvoice || !!quote) ? (
                        <button
                          className="primary"
                          disabled={
                            !!busy ||
                            !amount ||
                            (readFailed && mode !== "Request") ||
                            !!(pricedInvoice && !readyQuote) ||
                            (mode === "Pay" && !reg)
                          }
                          onClick={() =>
                            task(
                              mode === "Request"
                                ? "Creating request"
                                : "Preparing operation",
                              prepare,
                            )
                          }
                        >
                          {mode === "Request"
                            ? "Create private payment request"
                            : "Review " + mode.toLowerCase()}
                        </button>
                      ) : null}
                    </>
                  )}
                </section>
                {showBalances && (
                  <section className="panel stack notes-panel">
                    <h2>Private notes</h2>
                    {!notes.length && !snapshot?.paymentRequests?.length && (
                      <p>No local notes or requests yet.</p>
                    )}
                    {notes.map((n) => (
                      <Line
                        key={n.commitment}
                        label={n.status}
                        value={
                          masked
                            ? "••••"
                            : format(n.value) +
                              " " +
                              (n.tokenId.toLowerCase() === native
                                ? "BNB"
                                : n.tokenId.toLowerCase() ===
                                    share.toLowerCase()
                                  ? "ppUSDT"
                                  : n.tokenId.slice(0, 8) + "…")
                        }
                      />
                    ))}
                    {snapshot?.paymentRequests?.some(
                      (r) =>
                        !sales.some(
                          (s) =>
                            s.paymentId === r.paymentId ||
                            s.superseded?.includes(r.paymentId),
                        ),
                    ) && (
                      <p>
                        Some SDK requests have no matching order metadata.
                        Restore their original backup on a fresh profile. Never
                        reshare an old link.
                      </p>
                    )}
                  </section>
                )}
              </div>
            </>
          )}
          {compose && (
            <Editor
              kind={compose.kind}
              privateStore={compose.store || book?.store || ""}
              connected
              composition={compose}
              close={() => editor(undefined)}
              save={async (offer, store) => {
                draft({ offer, store });
                priced(undefined);
                go("Request");
              }}
            />
          )}
          {plan && (
            <Modal
              title="Confirm mainnet transaction"
              close={() => review(undefined)}
            >
              <div className="stack">
                {plan.action === "Pay" && link && (
                  <h2>
                    {link.title} · {link.code.slice(0, 8).toUpperCase()}
                  </h2>
                )}
                {plan.yieldDeadline && (
                  <>
                    <h2>
                      {plan.action === "Earn" ? "Add USDT" : "Redeem to USDT"}
                    </h2>
                    <p>
                      {plan.action === "Earn"
                        ? "Your wallet, approvals and deposit are public. New shares must pass screening."
                        : "Your wallet, the recipient and payout will be public."}
                    </p>
                    <small>
                      {now >= plan.yieldDeadline
                        ? "Quote expired. Close and review again."
                        : "Confirm before " +
                          new Date(plan.yieldDeadline).toLocaleTimeString()}
                    </small>
                  </>
                )}
                <p>{plan.summary}</p>
                {plan.relayDeadline && (
                  <small>
                    Relay quote expires at{" "}
                    {new Date(plan.relayDeadline).toLocaleTimeString()}. Close
                    and review again if it expires.
                  </small>
                )}
                <strong>This spends real funds and cannot be reversed.</strong>
                <button
                  className="primary"
                  disabled={
                    !!plan.insufficientGas ||
                    (!!plan.yieldDeadline && now >= plan.yieldDeadline)
                  }
                  onClick={() => {
                    review(undefined);
                    task("Submitting transaction", confirmPlan);
                  }}
                >
                  Confirm on BNB Chain
                </button>
              </div>
            </Modal>
          )}
        </>
      )}
    </>
  );
  if (!account || payment)
    return (
      <main className="live stack payment-page">
        <div className="between">
          <Logo />
          {exitButton}
        </div>
        <div className="checkout-heading">
          <h1>
            {payment
              ? link?.payTo
                ? "Checkout"
                : "Private checkout"
              : "Private invoice"}
          </h1>
          <Network />
        </div>
        {content}
      </main>
    );
  return (
    <Workspace
      mode={walletMode}
      busy={!!busy}
      go={go}
      lock={leave}
      details={() => {
        if (walletPage && !earning) {
          document
            .querySelector(".funding-panel")
            ?.scrollIntoView({ block: "nearest" });
        } else {
          expand(!expanded);
          window.scrollTo(0, 0);
        }
      }}
      expanded={showBalances}
      address={account.ownerAddress}
      store={book?.store}
      due={dueCount}
      toggle={() => {
        if (earning && !masked) reset();
        mask(!masked);
      }}
      masked={masked}
      invoice={!!pricedInvoice}
      sync={
        isBusiness
          ? () => task("Refreshing business", () => refresh(account, true))
          : undefined
      }
    >
      {content}
    </Workspace>
  );
}
