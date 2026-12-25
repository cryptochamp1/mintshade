import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  Wallet,
  ArrowLeft,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Download,
  Mail,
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
import { Business, desk, Rate } from "./MerchantDesk";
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
  const payment = location.hash.startsWith("#pay/");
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
  const [sales, orders] = useState<Sale[]>([]);
  const [state, orderState] = useState<Status>();
  const [readError, report] = useState("");
  const [now, tick] = useState(Date.now);
  const initialLink = useMemo(() => {
    try {
      return payment ? parseLink(location.hash.slice(5)) : undefined;
    } catch {
      return undefined;
    }
  }, [payment]);
  const link = state?.latest ?? initialLink;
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
  const payable =
    !!link &&
    !readError &&
    !checkout?.identityChanged &&
    checkout?.status === "Open";
  const [account, set] = useState<Account>(),
    [snapshot, store] = useState<Snapshot>(),
    [reg, registered] = useState<boolean>();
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
  const merchantView =
    mode === "Orders" ||
    mode === "Request" ||
    isBusiness ||
    mode === "Copilot" ||
    mode === "Privacy Center";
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
          old[code].requested === s.requested
        )
          return old;
        const { payload, latest, ...summary } = s;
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
        id: product.id,
        kind: "product",
        title: product.title,
        desc: product.desc,
        price: product.price,
        image: "",
        active: true,
        delivery: file ? "File" : "Manual",
        file,
        filename: file ? product.filename : undefined,
      },
    });
  }
  function go(next: string) {
    if (submitting.current) return;
    reset();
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
    if (!account || busy) return;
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
  }, [account, busy]);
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
        await a.session.discoverNotes();
      } catch {
        lastSync("");
        syncAt(undefined);
        setReadFailed(true);
        throw Error(
          "Could not sync private notes. Check your connection and retry before spending.",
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
    const a = await unlock(provider);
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
        invoice,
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
        await service(order, "create", { sale: ready });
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
    if (plan.action === "Pay") {
      if (
        !link ||
        !payable ||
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
      const lock = await service(link, "reserve", { attempt });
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
  const insights = {
    context: {
      balances: {
        USDT: 0,
        BNB: Number(format(balanceOf(native))),
        ppUSDT: Number(format(shares)),
      },
      live: true,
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
  return (
    <main className={"live stack" + (merchantView ? " merchant-view" : "")}>
      <div className="between">
        <Logo />
        {pilot && !account && !payment ? (
          <button
            onClick={() => {
              location.hash = "team";
            }}
          >
            Team console
          </button>
        ) : (
          <button disabled={!!busy} onClick={leave}>
            <ArrowLeft />
            {account
              ? "Lock & exit"
              : pilot
                ? "Back to wallet"
                : "Back to demo"}
          </button>
        )}
      </div>
      <div className="hero">
        <span className="eyebrow">BNB Smart Chain · Mainnet</span>
        <h1>
          {payment
            ? "Private checkout"
            : invoice && mode === "Request"
              ? "Private invoice"
              : mode === "Orders"
                ? "Private orders"
                : merchantView
                  ? mode
                  : "Private wallet"}
        </h1>
        <p>Privacy Pools v2 · Real funds</p>
        {account && !payment && dueCount > 0 && (
          <div className="buttons">
            <button disabled={!!busy} onClick={() => go("Customers")}>
              {dueCount} recurring invoices due
            </button>
          </div>
        )}
      </div>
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
      {payment && !request && (
        <p className="error">
          Invalid payment link. Ask the seller for a new request.
        </p>
      )}
      {link && <BuyerOrder link={link} state={checkout} error={readError} />}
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
      {!account ? (
        payment && !payable ? null : (
          <section className="panel stack">
            <h2>
              <ShieldCheck />{" "}
              {request
                ? "Pay " + amount + " " + token
                : "Unlock your private balance"}
            </h2>
            <p>
              Connect a BNB Chain wallet and sign the standard key derivation
              message. This creates local encryption keys. First use requires
              two matching signatures to check recovery. Signing costs no gas.
              Only use a wallet with repeatable signatures and a fresh,
              unrotated account.
            </p>
            <div className="note">
              Experimental mainnet integration. Protect your device, keep
              backups and verify every wallet prompt. No demo funds are usable
              here.
            </div>
            {!hosted && (
              <div className="note">
                Shared invoices, backup downloads and hosted checkout require a
                secure website. Open Mintshade in a wallet browser to continue.
              </div>
            )}
            <button
              disabled={!!busy}
              className="primary"
              onClick={() =>
                task("Connecting wallet", () =>
                  connect(
                    (window as Window & { ethereum?: EIP1193Provider })
                      .ethereum,
                  ),
                )
              }
            >
              <Wallet />
              Connect browser wallet
            </button>
            {import.meta.env.VITE_PRIVY_APP_ID && (
              <>
                <Field name="Embedded wallet · Email">
                  <input
                    disabled={sent || !!busy}
                    autoComplete="email"
                    type="email"
                    value={email}
                    onChange={(e) => write(e.target.value)}
                  />
                </Field>
                {sent && (
                  <Field name="Verification code">
                    <input
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={12}
                      value={code}
                      onChange={(e) => otp(e.target.value)}
                    />
                  </Field>
                )}
                <button
                  disabled={!!busy || !email || (sent && !code.trim())}
                  onClick={() =>
                    task("Signing in", async () => {
                      if (!sent) {
                        login.current = await (
                          await import("./privy")
                        ).emailLogin(email);
                        confirm(true);
                      } else {
                        const provider = await login.current!.verify(code);
                        otp("");
                        await connect(provider);
                      }
                    })
                  }
                >
                  <Mail />
                  {sent
                    ? "Verify & open embedded wallet"
                    : "Email sign-in code"}
                </button>
                {sent && (
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      login.current?.destroy();
                      login.current = null;
                      otp("");
                      confirm(false);
                    }}
                  >
                    Change email or resend code
                  </button>
                )}
              </>
            )}
            {!hosted && webApp && (
              <a className="button" href={webApp} rel="noreferrer">
                Open secure web checkout
              </a>
            )}
            {!hosted && (
              <p>
                For an external wallet, open the hosted web app in its wallet
                browser. This build has no native wallet extension.
              </p>
            )}
          </section>
        )
      ) : (
        <>
          {(!payment || payable || !state) && (
            <>
              <section className="panel stack">
                <div className="between wrap">
                  <h2>Connected wallet</h2>
                  {merchantView && (
                    <button
                      aria-expanded={expanded}
                      onClick={() => expand(!expanded)}
                    >
                      {expanded
                        ? "Hide wallet"
                        : account.ownerAddress.slice(0, 6) +
                          "…" +
                          account.ownerAddress.slice(-4) +
                          " · Details"}
                    </button>
                  )}
                </div>
                {readFailed && (
                  <div className="note stack" role="alert">
                    BNB Chain data unavailable. Local notes may be out of date.
                    Check your connection and sync before spending.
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
                {(!merchantView || expanded) && (
                  <>
                    <CopyBox value={account.ownerAddress} />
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
                      {reg === false && (
                        <button
                          disabled={!!busy}
                          onClick={() =>
                            review({
                              action: "Register",
                              summary:
                                "Complete BNB Chain registration with up to two public transactions. Gas applies. This does not pay a request.",
                              send: async () => {
                                const receipts =
                                  await account.session.registerKeystore();
                                if (receipts.some((r) => !r.status))
                                  throw Error(
                                    "Registration incomplete. Sync and retry the missing step.",
                                  );
                                return receipts.at(-1)?.txHash ?? "";
                              },
                            })
                          }
                        >
                          Register wallet
                        </button>
                      )}
                    </div>
                  </>
                )}
              </section>
              <section className="panel stack">
                <div className="tabs wallet-nav">
                  {(request ? ["Pay", ...modes] : modes).map((m) => (
                    <button
                      disabled={!!busy}
                      key={m}
                      className={
                        m === mode || (m === "Business" && isBusiness)
                          ? "selected"
                          : ""
                      }
                      onClick={() => {
                        go(m);
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {mode === "Copilot" ? (
                  <Copilot {...insights} />
                ) : mode === "Privacy Center" ? (
                  <PrivacyCenter {...insights} />
                ) : isBusiness ? (
                  book ? (
                    <Business
                      book={book}
                      repeat={(s) =>
                        task("Loading private product", () => repeat(s))
                      }
                      save={save}
                      sales={sales}
                      states={states}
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
                      sync={() =>
                        task("Refreshing business", () =>
                          refresh(account, true),
                        )
                      }
                    />
                  ) : (
                    <p>Reopen the wallet to load encrypted business records.</p>
                  )
                ) : mode === "Orders" ? (
                  <>
                    <h2>Private orders</h2>
                    <p>
                      Sync to check payments on BNB Chain. Files release
                      automatically after verification. Confirm other deliveries
                      manually.
                    </p>
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        task("Checking payments", () => refresh(account, true))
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
                      refunds. Restore with the same wallet and password. Wallet
                      recovery alone may not recover payment requests.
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
                            Earn: "Deposit public USDT for shielded ppUSDT shares through Aave v3. Rates vary. Protocol and liquidity risks apply. Minimum 10 shares.",
                            Request:
                              "Share privately. A request discloses its asset, amount and matching tag. Back up your account before sharing.",
                            Pay: "Verify the request with the intended merchant before sending. A relayed transfer needs an active shielded note.",
                            Redeem:
                              "Redeem ppUSDT shares for public USDT. The sender, recipient and amount are public. Requires BNB for gas.",
                            Withdraw:
                              "The recipient and amount will be public. Withdrawing ppUSDT delivers shares.",
                            Swap: "Swap shielded BNB into public USDT through the relayer. Recipient and output are visible.",
                            Send: "Send a private, relayed transfer to a registered pool account.",
                          } as Record<string, string>
                        )[mode]
                      }
                    </p>
                    {mode === "Earn" && <Rate balance={shares} hide={masked} />}
                    {mode === "Request" && !invoice && (
                      <div className="buttons">
                        <button
                          disabled={!!busy}
                          onClick={() => editor({ kind: "invoice" })}
                        >
                          New private invoice
                        </button>
                        <button disabled={!!busy} onClick={() => go("Copilot")}>
                          Draft with Copilot
                        </button>
                      </div>
                    )}
                    {pricedInvoice && (
                      <div className="stack order-card">
                        <h2>{pricedInvoice.offer.title}</h2>
                        <Line
                          label={pricedInvoice.store}
                          value={pricedInvoice.offer.price.toFixed(2) + " USDT"}
                        />
                        <Line
                          label="Delivery"
                          value={
                            pricedInvoice.offer.file ||
                            sales.find(
                              (s) => s.code === pricedInvoice.renewCode,
                            )?.attachment
                              ? "Encrypted file"
                              : "Manual"
                          }
                        />
                        {pricedInvoice.offer.due && (
                          <Line label="Due" value={pricedInvoice.offer.due} />
                        )}
                        {pricedInvoice.offer.internalNote && (
                          <small>
                            Merchant only · {pricedInvoice.offer.internalNote}
                          </small>
                        )}
                        <button
                          disabled={!!busy}
                          onClick={() => {
                            draft(undefined);
                            priced(undefined);
                            reset();
                          }}
                        >
                          Discard draft
                        </button>
                        <p>
                          The buyer pays with yield-bearing ppUSDT shares. The
                          router quotes their current redemption value. Prices
                          change and gas costs extra.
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
                            value={asset}
                            onChange={(e) => {
                              pick(e.target.value as keyof typeof tokens);
                            }}
                          >
                            <option>BNB</option>
                            <option>ppUSDT</option>
                          </select>
                        </Field>
                      )}
                    {["Send", "Swap", "Withdraw", "Redeem"].includes(mode) && (
                      <Field name="Recipient on BNB Chain">
                        <input
                          value={recipient}
                          onChange={(e) => to(e.target.value)}
                          placeholder="0x…"
                        />
                      </Field>
                    )}
                    {!pricedInvoice && (
                      <Field
                        name={"Amount · " + (mode === "Earn" ? "USDT" : token)}
                      >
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
                    {mode !== "Pay" || payable ? (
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
              {(!merchantView || expanded) && (
                <section className="panel stack">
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
                              : n.tokenId.toLowerCase() === share.toLowerCase()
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
                      Some SDK requests have no matching order metadata. Restore
                      their original backup on a fresh profile. Never reshare an
                      old link.
                    </p>
                  )}
                </section>
              )}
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
    </main>
  );
}
