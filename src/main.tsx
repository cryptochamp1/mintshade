import { Landing, landingSections } from "./Landing";
import { Proof } from "./Proof";
import { useEffect, useState, useRef, lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/manrope/index.css";
import {
  Sparkles,
  BriefcaseBusiness,
  LayoutDashboard,
  Check,
  Wallet,
  ArrowLeftRight,
  ChartNoAxesCombined,
  Store,
  ReceiptText,
  Users,
  History,
  Settings,
  HelpCircle,
  Bell,
  ChevronDown,
  ChevronsUpDown,
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  ArrowRight,
  ShieldCheck,
  Eye,
  EyeOff,
  Search,
  Download,
  Menu,
  X,
  Trash2,
  TrendingUp,
  Ellipsis,
  ArrowDown,
  Building2,
} from "lucide-react";
import {
  api,
  State,
  Token,
  qty,
  money,
  prices,
  assets,
  seed,
  total,
  when,
  Entry,
  id,
  round,
  reconcile,
  transfer,
  Offer,
  InvoiceDraft,
  Order,
  hosted,
  shopId,
  Person,
} from "./model";
import {
  Logo,
  Modal,
  Splash,
  Coin,
  Chart,
  ActivityList,
  Field,
  Line,
  TokenSelect,
  exportRows,
  CopyBox,
} from "./ui";
import { Copilot, PrivacyCenter } from "./Copilot";
import { Team } from "./Team";
import {
  Buyer,
  Commerce,
  PrivateInvoices,
  Editor,
  type Composition,
} from "./commerce";
import "./style.css";
import { loadBeforeUnlock } from "./loadBeforeUnlock";
function LoadProblem() {
  return (
    <main className="live stack">
      <Logo />
      <section className="panel stack" role="alert">
        <h1>Mintshade couldn’t load</h1>
        <p>
          Check your connection and reload this page. If you opened a payment
          link, keep this tab open so you can return to the same checkout.
        </p>
        <button className="primary" onClick={() => window.location.reload()}>
          Reload page
        </button>
      </section>
    </main>
  );
}
const Live = lazy(() =>
  loadBeforeUnlock("wallet", () => import("./Live")).catch(() => ({
    default: LoadProblem,
  })),
);
const pages = {
  Overview: LayoutDashboard,
  Wallet,
  Swap: ArrowLeftRight,
  Earn: ChartNoAxesCombined,
  Store,
  Payments: ReceiptText,
  Payroll: Users,
  Activity: History,
  Business: BriefcaseBusiness,
  Copilot: Sparkles,
  "Privacy Center": ShieldCheck,
};
type Page = keyof typeof pages;
const storage = "mintshade.demo.1";
function load(): State {
  const s = localStorage.getItem(storage);
  if (s) return JSON.parse(s);
  const init = seed();
  localStorage.setItem(storage, JSON.stringify(init));
  return init;
}
function App() {
  const [s, set] = useState(load),
    ref = useRef(s);
  const [sid, identify] = useState(""),
    [toast, notify] = useState(""),
    [offline, disconnect] = useState(false);
  const [personal, setPersonal] = useState(
    () => localStorage.getItem("mintshade.personal") === "1",
  );
  const [compose, editor] = useState<Composition>();
  const [page, nav] = useState<Page>("Overview"),
    [menu, toggle] = useState(false),
    [dialog, show] = useState(""),
    [token, choose] = useState<Token>("USDT"),
    [entry, select] = useState<Entry>(),
    [live, connect] = useState<{
      initialInvoice?: InvoiceDraft;
      initialOrders?: boolean;
      initialMode?: string;
    }>();
  const [search, query] = useState(""),
    [filter, filterBy] = useState("All"),
    [confirm, ask] = useState<{ message: string; action: () => void }>();
  const [pending, wait] = useState(false);
  const [selection, mark] = useState<string[]>(s.people.map((p) => p.id));
  function commit(state: State) {
    try {
      localStorage.setItem(storage, JSON.stringify(state));
      ref.current = state;
      set(state);
    } catch {
      throw Error("Device storage full. Try a smaller file.");
    }
  }
  function go(p: Page) {
    nav(p);
    show("");
    toggle(false);
    query("");
    filterBy("All");
    scrollTo(0, 0);
  }
  function action(a: string, t: Token = "USDT") {
    choose(t);
    show(a);
    toggle(false);
  }
  function request(initialInvoice: InvoiceDraft) {
    connect({ initialInvoice });
  }
  function detail(e: Entry) {
    select(e);
    show("Transaction details");
  }
  function success(message: string) {
    show("");
    notify(message);
  }
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  async function sync(offers?: Offer[], state = ref.current) {
    if (!hosted) {
      if (offers) commit({ ...state, offers });
      return;
    }
    const code = await shopId(state.key);
    const r = await api(
      "manage/" + code,
      offers ? { offers, store: state.store, about: state.about } : undefined,
      state.key,
    );
    identify(code);
    disconnect(false);
    const curr = offers
      ? { ...ref.current, offers, store: state.store, about: state.about }
      : ref.current;
    commit(reconcile(curr, r.orders));
  }
  useEffect(() => {
    scrollTo(0, 0);
    if (!hosted || live) return;
    const onError = () => disconnect(true);
    sync(ref.current.offers).catch(onError);
    const poll = setInterval(() => {
      if (!document.hidden) sync().catch(onError);
    }, 8000);
    return () => clearInterval(poll);
  }, [live]);
  function localPay(o: Offer, refId: string) {
    const prior = s.orders.find((order) => order.id === refId);
    if (prior) return prior;
    if (o.kind === "invoice" && s.orders.some((order) => order.offer === o.id))
      throw Error("Invoice already paid");
    const order = {
      id: refId,
      offer: o.id,
      title: o.title,
      price: o.price,
      kind: o.kind,
      time: Date.now(),
      status: o.file
        ? "Delivered"
        : o.kind === "invoice"
          ? "Paid"
          : "Awaiting delivery",
    };
    commit(reconcile(s, [order, ...s.orders]));
    return order;
  }
  function manage(o: Order, status: string) {
    ask({
      message:
        status === "Refunded"
          ? "Return " +
            money(o.price) +
            " from your demo USDT balance for " +
            o.title +
            "?"
          : "Confirm delivery of " + o.title + "?",
      action: async () => {
        try {
          wait(true);
          const next = reconcile(
            ref.current,
            ref.current.orders.map((r) =>
              r.id === o.id ? { ...r, status } : r,
            ),
          );
          if (hosted) await api("update/" + sid, { id: o.id, status }, s.key);
          commit(next);
          notify("Order updated");
        } catch (e) {
          notify((e as Error).message);
        } finally {
          ask(undefined);
          wait(false);
        }
      },
    });
  }
  const matches = s.history.filter(
    (r) =>
      (filter === "All" || filter === r.kind) &&
      (r.detail + " " + r.title + " " + r.token + " " + r.id)
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const chosen = s.people.filter((p) => selection.includes(p.id)),
    run = chosen.reduce((a, p) => a + p.amount, 0);
  const balance = total(s.balances),
    masked = (n: number) => (s.hide ? "••••••" : money(n));
  const unRead = s.history.filter((r) => r.time > s.read);
  const navButton = (p: Page) => {
    const Icon = pages[p];
    return (
      <button
        key={p}
        className={page === p ? "selected" : ""}
        onClick={() => go(p)}
      >
        <Icon />
        {p}
      </button>
    );
  };
  const accounts = (
    <section className="panel assets">
      <div className="between">
        <h2>Your assets</h2>
        {page === "Overview" && (
          <button className="link" onClick={() => go("Wallet")}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      {assets.map((t) => (
        <button
          key={t}
          className="asset"
          onClick={() => action("Asset details", t)}
        >
          <Coin token={t} />
          <span className="grow">
            <b>{t}</b>
            <small>
              {
                {
                  USDT: "Tether USD",
                  BNB: "BNB Chain",
                  ppUSDT: "Yield shares",
                }[t]
              }
            </small>
          </span>
          <span className="right">
            <b>{masked(s.balances[t] * prices[t])}</b>
            <small>
              {s.hide ? "••••" : qty(s.balances[t])} {t}
            </small>
          </span>
        </button>
      ))}
    </section>
  );
  const history = (
    <section className="panel history">
      <div className="between wrap">
        <h2>{page === "Activity" ? "Transactions" : "Recent activity"}</h2>
        {page !== "Activity" ? (
          <button className="link" onClick={() => go("Activity")}>
            View all <ArrowRight />
          </button>
        ) : (
          <button onClick={() => exportRows(matches)}>
            <Download />
            Export CSV
          </button>
        )}
      </div>
      {page === "Activity" && (
        <div className="filters">
          <div className="search">
            <Search />
            <input
              placeholder="Search transactions"
              value={search}
              onChange={(e) => query(e.target.value)}
            />
          </div>
          <select value={filter} onChange={(e) => filterBy(e.target.value)}>
            {[
              "All",
              "Sent",
              "Received",
              "Store",
              "Swap",
              "Earn",
              "Payroll",
            ].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </div>
      )}
      <ActivityList
        rows={matches.slice(0, page === "Activity" ? undefined : 5)}
        hide={s.hide}
        select={detail}
      />
    </section>
  );
  const hero = (
    <section className="hero">
      <div className="row">
        <span>Total balance</span>
        <button
          className="icon"
          aria-label={s.hide ? "Show balance" : "Hide balance"}
          onClick={() => commit({ ...s, hide: !s.hide })}
        >
          {s.hide ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <div className="balance">{masked(balance)}</div>
      <div className="row performance">
        <span>
          <TrendingUp />{" "}
          {s.hide
            ? "••••"
            : "+$2,864.72 (" +
              ((2864.72 / Math.max(1, balance - 2864.72)) * 100).toFixed(2) +
              "%)"}
        </span>{" "}
        <small>Past 30 days</small>
      </div>
      <div className="buttons">
        <button className="primary" onClick={() => action("Send")}>
          <ArrowUpRight />
          Send
        </button>
        <button onClick={() => action("Receive")}>
          <ArrowDownLeft />
          Receive
        </button>
        <button onClick={() => go("Swap")}>
          <ArrowLeftRight />
          Swap
        </button>
        <button
          aria-label="More actions"
          onClick={() => action("More actions")}
        >
          <Ellipsis />
        </button>
      </div>
    </section>
  );
  const intake = {
    onNavigate: (name: string) => {
      if (name === "Private orders") connect({ initialOrders: true });
      else if (name === "Settings") action("Settings");
      else if (Object.hasOwn(pages, name)) go(name as Page);
      else connect({ initialMode: name });
    },
    onInvoice: (draft: import("./copilotEngine").Draft) =>
      editor({ kind: "invoice", draft }),
    onProduct: (draft: import("./copilotEngine").Draft) =>
      editor({ kind: "product", draft }),
    context: {
      balances: s.balances,
      hide: s.hide,
      orders: s.orders.map(({ time, price, status }) => ({
        time,
        price,
        status,
      })),
      pendingInvoices: s.offers.filter(
        (o) =>
          o.active &&
          o.kind === "invoice" &&
          !s.orders.some((r) => r.offer === o.id),
      ).length,
      payrollUSDT: s.people.reduce((n, p) => n + p.amount, 0),
    },
  };
  if (live)
    return (
      <Suspense fallback={<Splash />}>
        <Live {...live} back={() => connect(undefined)} />
      </Suspense>
    );
  return (
    <div className="layout">
      {menu && <div className="shade" onClick={() => toggle(false)} />}
      <aside className={menu ? "open" : ""}>
        <div className="between">
          <Logo />
          <button className="icon mobile" onClick={() => toggle(false)}>
            <X />
          </button>
        </div>
        <button className="workspace" onClick={() => action("Workspace")}>
          <span className="workspaceIcon">
            <Building2 />
          </span>
          <span className="grow">
            <b>{s.store}</b>
            <small>{personal ? "Personal account" : "Business account"}</small>
          </span>
          <ChevronsUpDown />
        </button>
        <nav>
          {(["Overview", "Wallet", "Swap", "Earn"] as Page[]).map(navButton)}
          {!personal && (
            <>
              <div className="navlabel">Merchant</div>
              {(["Store", "Payments", "Payroll", "Business"] as Page[]).map(
                navButton,
              )}
            </>
          )}
          <div className="navlabel">Manage</div>
          {navButton("Activity")}
          {navButton("Copilot")}
          {navButton("Privacy Center")}
          <button onClick={() => action("Settings")}>
            <Settings />
            Settings
          </button>
        </nav>
        <div className="sidebottom">
          <button onClick={() => action("Help")}>
            <HelpCircle />
            Help center
          </button>
          <button className="profile" onClick={() => action("Settings")}>
            <span className="avatar">
              {s.name
                .split(" ")
                .map((x) => x[0])
                .join("")
                .slice(0, 2)}
            </span>
            <span className="grow">
              <b>{s.name}</b>
              <small>Account owner</small>
            </span>
            <ChevronsUpDown />
          </button>
        </div>
      </aside>
      <main className="screen">
        <header>
          <div className="row">
            <button
              aria-label="Menu"
              className="icon mobile"
              onClick={() => toggle(true)}
            >
              <Menu />
            </button>
            <h1>{page}</h1>
          </div>
          <div className="row tools">
            <button className="network" onClick={() => action("Network")}>
              <Coin token="BNB" />
              <span>BNB Chain</span>
              <ChevronDown />
            </button>
            <button className="demo" onClick={() => action("Workspace")}>
              <i />
              Demo<span> mode</span>
            </button>
            <button
              aria-label="Notifications"
              className="icon bell"
              onClick={() => {
                show("Notifications");
                commit({ ...s, read: Date.now() });
              }}
            >
              <Bell />
              {unRead.length > 0 && <i />}
            </button>
            <button
              className="connect"
              onClick={() => action("Connect wallet")}
            >
              <Wallet />
              <span>Connect wallet</span>
            </button>
          </div>
        </header>
        <div className="content stack" key={page}>
          {offline && (
            <div className="note">
              Store sync unavailable.{" "}
              <button
                onClick={() => sync(s.offers).catch((e) => notify(e.message))}
              >
                Retry
              </button>
            </div>
          )}
          {page === "Overview" && hero}
          {page === "Copilot" && <Copilot {...intake} />}
          {page === "Privacy Center" && (
            <PrivacyCenter
              {...intake}
              onToggleMask={() => commit({ ...s, hide: !s.hide })}
              onRecovery={() => connect({ initialMode: "Recovery" })}
            />
          )}
          {page === "Business" && (
            <>
              <section className="hero">
                <span className="eyebrow">Merchant workspace</span>
                <h2>Manage your business</h2>
                <p>
                  Connect to your private workspace to see real orders, balances
                  and recurring work.
                </p>
                <div className="buttons">
                  <button
                    className="primary"
                    onClick={() => connect({ initialMode: "Business" })}
                  >
                    Open business dashboard
                  </button>
                  <button onClick={() => editor({ kind: "invoice" })}>
                    New private invoice
                  </button>
                </div>
              </section>
              <section className="panel stack">
                <h2>Merchant tools</h2>
                <div className="tool-grid">
                  {Object.entries({
                    Products: "Repeat private checkouts",
                    Customers: "Contacts and recurring invoices",
                    Payroll: "Private transfers and refunds",
                    Reports: "Order history and exports",
                    Treasury: "Reserves and variable yield",
                    "Team & API": "Access and integrations",
                    Recovery: "Check or restore a backup",
                  }).map(([name, desc]) => (
                    <button
                      key={name}
                      onClick={() => connect({ initialMode: name })}
                    >
                      <b>{name}</b>
                      <small>{desc}</small>
                    </button>
                  ))}
                </div>
              </section>
              <section className="panel stack">
                <Team />
              </section>
            </>
          )}
          {!personal && page === "Overview" && (
            <div className="dashboard-overview">
              <button onClick={() => go("Payments")}>
                <small>Demo sales</small>
                <b>
                  {masked(
                    s.orders
                      .filter((o) => o.status !== "Refunded")
                      .reduce((a, b) => a + b.price, 0),
                  )}
                </b>
              </button>
              <button onClick={() => go("Store")}>
                <small>To deliver</small>
                <b>
                  {
                    s.orders.filter((r) => r.status === "Awaiting delivery")
                      .length
                  }{" "}
                  orders
                </b>
              </button>
              <button onClick={() => go("Copilot")}>
                <small>Mintshade Copilot</small>
                <b>
                  Draft with AI <Sparkles />
                </b>
              </button>
            </div>
          )}
          {(!personal || page !== "Overview") &&
            ["Overview", "Payments", "Store"].includes(page) && (
              <PrivateInvoices
                store={s.store}
                request={request}
                orders={() => connect({ initialOrders: true })}
              />
            )}
          {page === "Overview" && (
            <>
              <div className="analytics">
                <Chart total={balance} hide={s.hide} />
                {accounts}
              </div>
              {history}
            </>
          )}
          {page === "Wallet" && (
            <>
              {hero}
              <div className="analytics">
                {accounts}
                <section className="panel stack">
                  <h2>
                    <ShieldCheck />
                    Privacy Pools v2
                  </h2>
                  <p>
                    Connect your wallet to shield BNB and manage real notes in a
                    separate mainnet workspace.
                  </p>
                  <button
                    className="primary"
                    onClick={() => action("Connect wallet")}
                  >
                    Open live wallet <ArrowRight />
                  </button>
                  <button onClick={() => action("Withdraw")}>
                    Demo withdrawal
                  </button>
                  <Proof />
                </section>
              </div>
              {history}
            </>
          )}
          {page === "Activity" && history}
          {["Payments", "Store"].includes(page) && (
            <Commerce
              key={page}
              s={s}
              view={page}
              sid={sid}
              save={sync}
              localPay={localPay}
              manage={manage}
              invoice={request}
            />
          )}
          {page === "Earn" && (
            <>
              <section className="hero">
                <span>Yield position · ppUSDT</span>
                <div className="balance">
                  {masked(s.balances.ppUSDT * prices.ppUSDT)}
                </div>
                <p>
                  {s.hide ? "••••" : qty(s.balances.ppUSDT)} shares ·
                  Illustrative rate 4.2% APY
                </p>
                <div className="buttons">
                  <button
                    className="primary"
                    onClick={() => action("Deposit USDT")}
                  >
                    <Plus />
                    Deposit
                  </button>
                  <button onClick={() => action("Redeem")}>
                    <ArrowUpRight />
                    Redeem
                  </button>
                </div>
              </section>
              <section className="panel stack">
                <h2>Position details</h2>
                <Line label="Protocol" value="Aave v3 · Privacy Pools" />
                <Line label="Sample share value" value="1.04 USDT" />
                <Line
                  label="Estimated monthly earnings"
                  value={masked((s.balances.ppUSDT * 1.04 * 0.042) / 12)}
                />
                <p>
                  Demo prices and rates are fixed. Live yield varies and
                  involves protocol, liquidity and stablecoin risks.
                </p>
              </section>
            </>
          )}
          {page === "Swap" && (
            <section className="panel narrow">
              <h2>Swap assets</h2>
              <Funds
                key={page}
                token="BNB"
                mode="Swap"
                s={s}
                done={(next) => {
                  commit(next);
                  notify("Demo swap completed");
                  go("Wallet");
                }}
              />
            </section>
          )}
          {page === "Payroll" && (
            <>
              <section className="hero">
                <span>Selected payroll · {chosen.length} people</span>
                <div className="balance">{masked(run)}</div>
                <div className="buttons">
                  <button
                    className="primary"
                    disabled={!run}
                    onClick={() => action("Review payroll")}
                  >
                    Review payroll
                    <ArrowRight />
                  </button>
                  <button onClick={() => action("Add recipient")}>
                    <Plus />
                    Add recipient
                  </button>
                </div>
              </section>
              <section className="panel">
                <div className="between wrap">
                  <h2>Team members</h2>
                  <button onClick={() => connect({ initialMode: "Payroll" })}>
                    Open private payroll
                  </button>
                </div>
                {s.people.map((p) => (
                  <div key={p.id} className="record">
                    <input
                      aria-label={p.name}
                      type="checkbox"
                      checked={selection.includes(p.id)}
                      onChange={(e) =>
                        mark(
                          e.target.checked
                            ? [...selection, p.id]
                            : selection.filter((i) => i !== p.id),
                        )
                      }
                    />
                    <span className="grow">
                      <b>{p.name}</b>
                      <small>{p.address}</small>
                    </span>
                    {masked(p.amount)}
                    <button
                      className="icon"
                      aria-label="Remove recipient"
                      onClick={() =>
                        ask({
                          message: "Remove " + p.name + " from the team?",
                          action: () => {
                            commit({
                              ...s,
                              people: s.people.filter((x) => x.id !== p.id),
                            });
                            ask(undefined);
                          },
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </section>
              <section className="panel">
                <h2>Pay runs</h2>
                <ActivityList
                  rows={s.history.filter((r) => r.kind === "Payroll")}
                  hide={s.hide}
                  select={detail}
                />
              </section>
            </>
          )}
        </div>
      </main>
      <div className="bottombar">
        {(
          [
            "Overview",
            "Wallet",
            personal ? "Copilot" : "Store",
            "Activity",
          ] as Page[]
        ).map(navButton)}
        <button onClick={() => toggle(true)}>
          <Menu />
          More
        </button>
      </div>
      {compose && (
        <Editor
          kind={compose.kind}
          composition={compose}
          privateStore={s.store}
          close={() => editor(undefined)}
          save={async (offer, store) => request({ offer, store })}
        />
      )}
      {dialog && (
        <Modal title={dialog} close={() => show("")}>
          {["Send", "Receive", "Withdraw", "Redeem", "Deposit USDT"].includes(
            dialog,
          ) && (
            <Funds
              key={dialog}
              s={s}
              token={token}
              mode={dialog}
              done={(next) => {
                commit(next);
                success("Demo transaction completed");
              }}
            />
          )}
          {dialog === "More actions" && (
            <div className="stack">
              <button onClick={() => action("Withdraw")}>Withdraw</button>
              <button onClick={() => go("Payments")}>Request payment</button>
              <button onClick={() => go("Earn")}>Earn yield</button>
            </div>
          )}
          {dialog === "Asset details" && (
            <div className="stack">
              <Coin token={token} />
              <h2>
                {qty(s.balances[token])} {token}
              </h2>
              <Line label="Sample price" value={money(prices[token])} />
              <button onClick={() => action("Send", token)}>
                Send {token}
              </button>
              <button onClick={() => action("Receive", token)}>
                Receive {token}
              </button>
            </div>
          )}
          {dialog === "Transaction details" && entry && (
            <div className="stack">
              <div className="success">
                <Check />
              </div>
              <h2 className="center">{entry.title}</h2>
              <Line
                label="Amount"
                value={qty(entry.amount) + " " + entry.token}
              />
              <Line label="Details" value={entry.detail} />
              <Line
                label="Date"
                value={new Date(entry.time).toLocaleString()}
              />
              <Line
                label="Visibility"
                value={entry.shield ? "Private · Demo" : "Public · Demo"}
              />
              <Line label="Receipt" value={"#" + entry.id.slice(0, 8)} />
              <button onClick={() => exportRows([entry])}>
                <Download />
                Download demo receipt
              </button>
            </div>
          )}
          {["Workspace", "Network", "Connect wallet"].includes(dialog) && (
            <div className="stack">
              <div className="note">
                <ShieldCheck />
                Demo mode uses sample balances, prices and transactions. No real
                funds move here.
              </div>
              {dialog === "Workspace" && (
                <div className="tabs">
                  {["Business", "Personal"].map((n, i) => (
                    <button
                      className={personal === !!i ? "selected" : ""}
                      key={n}
                      onClick={() => {
                        setPersonal(!!i);
                        localStorage.setItem("mintshade.personal", String(i));
                        go("Overview");
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              )}
              <Line label="Network" value="BNB Smart Chain · 56" />
              <p>
                The live wallet opens a separate workspace for real Privacy
                Pools v2 operations. Mainnet actions require a wallet and gas.
              </p>
              <button
                className="primary"
                onClick={() => {
                  show("");
                  connect({});
                }}
              >
                <Wallet />
                Continue to live wallet
              </button>
              <button onClick={() => show("Settings")}>
                Edit demo workspace
              </button>
            </div>
          )}
          {dialog === "Settings" && (
            <SettingsForm
              s={s}
              save={async (next) => {
                if (hosted) await sync(next.offers, next);
                commit({
                  ...ref.current,
                  store: next.store,
                  name: next.name,
                  about: next.about,
                });
                success("Workspace saved");
              }}
            />
          )}
          {dialog === "Help" && (
            <div className="stack">
              {[
                [
                  "How do I collect a private payment?",
                  "Choose New private invoice, enter a USDT price and review the ppUSDT quote in the live wallet. Share the request privately. Reopen Private orders with the same wallet and sync to check payment before delivery.",
                ],
                [
                  "How do I try checkout?",
                  "Open Store, share a product and open the preview. Simulate payment, then check Orders. Demo products and files are public to link holders.",
                ],
                [
                  "What stays private?",
                  "A relayed in-pool payment shields addresses and amounts. Deposits and withdrawals are public. Timings and metadata can still be correlated.",
                ],
                [
                  "How is my workspace saved?",
                  "Demo records live on this device. The web store syncs listings and orders to its local server. Clearing browser storage loses merchant access.",
                ],
                [
                  "What is ppUSDT?",
                  "A yield-bearing share backed by an Aave USDT position. The underlying value varies.",
                ],
              ].map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          )}
          {dialog === "Notifications" && (
            <ActivityList
              rows={s.history.slice(0, 5)}
              hide={s.hide}
              select={detail}
            />
          )}
          {dialog === "Add recipient" && (
            <Recipient
              save={(p) => {
                commit({ ...s, people: [...s.people, p] });
                mark([...selection, p.id]);
                success("Recipient added");
              }}
            />
          )}
          {dialog === "Review payroll" && (
            <div className="stack">
              {chosen.map((p) => (
                <Line key={p.id} label={p.name} value={money(p.amount)} />
              ))}
              <Line label="Total" value={money(run) + " USDT"} />
              {run > s.balances.USDT ? (
                <p>Insufficient USDT</p>
              ) : (
                <button
                  className="primary"
                  onClick={() => {
                    commit(
                      chosen.reduce(
                        (a, p) =>
                          transfer(
                            a,
                            -p.amount,
                            "USDT",
                            "Payroll",
                            "Payroll",
                            p.name,
                            true,
                          ),
                        s,
                      ),
                    );
                    mark([]);
                    success("Demo payroll completed");
                  }}
                >
                  Confirm demo payroll
                </button>
              )}
            </div>
          )}
        </Modal>
      )}
      {confirm && (
        <Modal title="Confirm action" close={() => ask(undefined)}>
          <div className="stack">
            <p>{confirm.message}</p>
            <button
              className="primary"
              disabled={pending}
              onClick={confirm.action}
            >
              Confirm
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
    </div>
  );
}
function SettingsForm({
  s,
  save,
}: {
  s: State;
  save: (s: State) => Promise<void>;
}) {
  const [o, set] = useState(s),
    [error, fail] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save(o).catch((e) => fail(e.message));
      }}
    >
      {(["name", "store", "about"] as const).map((f, i) => (
        <Field
          name={["Your name", "Store name", "Store description"][i]}
          key={f}
        >
          <input
            required
            pattern=".*\S.*"
            maxLength={i === 2 ? 150 : 30}
            value={o[f]}
            onChange={(e) => set({ ...o, [f]: e.target.value })}
          />
        </Field>
      ))}
      {error && <p className="error">{error}</p>}
      <button className="primary">Save changes</button>
    </form>
  );
}
function Recipient({ save }: { save: (p: Person) => void }) {
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        save({
          id: id(),
          name: String(d.get("name")),
          address: String(d.get("address")),
          amount: Number(d.get("amount")),
        });
      }}
    >
      <Field name="Full name">
        <input name="name" required maxLength={50} />
      </Field>
      <Field name="Email or wallet">
        <input name="address" required maxLength={80} />
      </Field>
      <Field name="Pay (USDT)">
        <input
          type="number"
          name="amount"
          required
          min=".01"
          max="1000000"
          step=".01"
        />
      </Field>
      <button className="primary">Add recipient</button>
    </form>
  );
}
function Funds({
  s,
  mode,
  token,
  done,
}: {
  s: State;
  mode: string;
  token: Token;
  done: (s: State) => void;
}) {
  const swap = mode === "Swap",
    receive = mode === "Receive",
    earn = mode === "Redeem" || mode === "Deposit USDT",
    send = mode === "Send" || mode === "Withdraw";
  const [from, setFrom] = useState<Token>(mode === "Redeem" ? "ppUSDT" : token),
    to: Token = earn
      ? from === "USDT"
        ? "ppUSDT"
        : "USDT"
      : from === "USDT"
        ? "BNB"
        : "USDT";
  const [amount, change] = useState(""),
    [address, setAddress] = useState(""),
    [review, check] = useState(false),
    [error, fail] = useState("");
  const n = Number(amount),
    out = round(((n * prices[from]) / prices[to]) * (swap ? 0.997 : 1));
  function submit() {
    try {
      if (
        n <= 0 ||
        !Number.isFinite(n) ||
        n > 1e7 ||
        (!receive && n > s.balances[from])
      )
        throw Error("Check the amount and available balance.");
      if (send && !address.trim()) throw Error("Enter the recipient.");
      if (!review) {
        check(true);
        return;
      }
      if (swap || earn) {
        const next = {
          ...s,
          balances: { ...s.balances, [from]: round(s.balances[from] - n) },
        };
        done(
          transfer(
            next,
            out,
            to,
            swap ? "Swapped " + from : mode,
            swap ? "Swap" : "Earn",
            qty(n) + " " + from + " → " + to,
            !swap,
          ),
        );
      } else
        done(
          transfer(
            s,
            receive ? n : -n,
            from,
            receive
              ? "Payment received"
              : mode === "Send"
                ? "Payment sent"
                : "Withdrawal",
            receive ? "Received" : "Sent",
            address || "Demo deposit",
            mode !== "Withdraw",
          ),
        );
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        fail("");
        submit();
      }}
    >
      {review ? (
        <>
          <Line
            label={receive ? "Receive" : "You pay"}
            value={qty(n) + " " + from}
          />
          {send && <Line label="Recipient" value={address} />}
        </>
      ) : (
        <>
          {send && (
            <Field name="Recipient">
              <input
                required
                maxLength={80}
                placeholder="Wallet address or email"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </Field>
          )}
          <div className="quantity">
            <small>{receive ? "Receive" : "You pay"}</small>
            <div className="between">
              <input
                type="number"
                aria-label="Amount"
                required
                step=".00000001"
                min=".00000001"
                placeholder="0.00"
                value={amount}
                onChange={(e) => change(e.target.value)}
              />
              {earn ? (
                <b>{from}</b>
              ) : (
                <TokenSelect value={from} onChange={setFrom} />
              )}
            </div>
            {!receive && (
              <button
                type="button"
                className="link"
                onClick={() => change(String(s.balances[from]))}
              >
                Available · {qty(s.balances[from])} {from}
              </button>
            )}
          </div>
          {swap && (
            <button
              type="button"
              className="reverse"
              aria-label="Reverse swap"
              onClick={() => {
                setFrom(to);
                change("");
              }}
            >
              <ArrowDown />
            </button>
          )}
        </>
      )}
      {(swap || earn) && (
        <>
          <Line label="You receive" value={qty(out) + " " + to} />
          <Line
            label={swap ? "Swap fee" : "Share rate"}
            value={swap ? "0.30%" : "1.04 USDT"}
          />
        </>
      )}
      <div className="note">
        <ShieldCheck />
        Demo only · No funds will move.
      </div>
      {error && <div className="error">{error}</div>}
      <button className="primary">
        {review
          ? "Confirm demo transaction"
          : "Review " + mode.toLowerCase().replace("usdt", "USDT")}
      </button>
      {review && (
        <button type="button" onClick={() => check(false)}>
          Edit details
        </button>
      )}
    </form>
  );
}
function Root() {
  // Installed wallets load the workspace at the original root URL. The Expo
  // bridge can also arrive after the React bundle has already mounted.
  const [embedded, setEmbedded] = useState(
    () =>
      "ReactNativeWebView" in window ||
      matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone === true),
  );
  useEffect(() => {
    const attach = () => {
      if ("ReactNativeWebView" in window) setEmbedded(true);
    };
    window.addEventListener("mintshade:attach", attach);
    attach();
    return () => window.removeEventListener("mintshade:attach", attach);
  }, []);
  const [intro, set] = useState(
    !sessionStorage.getItem("seen") && !location.hash,
  );
  useEffect(() => {
    sessionStorage.setItem("seen", "1");
    const t = setTimeout(() => set(false), 1750);
    return () => clearTimeout(t);
  }, []);
  const [hash, update] = useState(location.hash);
  const [generation, lock] = useState(0);
  const pilot = import.meta.env.VITE_LIVE_ONLY === "1";
  const exit = () => {
    const home = embedded || !hosted ? "" : pilot ? "#app" : "#demo";
    history.replaceState(null, "", location.pathname + location.search + home);
    update(home);
    lock((i) => i + 1);
  };
  useEffect(() => {
    const refresh = () => update(location.hash);
    window.addEventListener("hashchange", refresh);
    refresh();
    return () => window.removeEventListener("hashchange", refresh);
  }, []);
  if (hosted && !embedded && landingSections.includes(hash))
    return <Landing section={hash} />;
  // Open direct links outside the demo workspace so no demo-store sync takes place.
  if (hash === "#team")
    return (
      <main className="live stack">
        <div className="between">
          <Logo />
          <button onClick={exit}>Exit console</button>
        </div>
        <section className="panel stack">
          <Team />
        </section>
      </main>
    );
  if (
    pilot ||
    hash === "#app" ||
    hash.startsWith("#pay/") ||
    hash === "#business" ||
    hash === "#wallet"
  )
    return (
      <Suspense fallback={<Splash />}>
        <Live
          key={hash + ":" + generation}
          initialMode={
            hash === "#business" ||
            hash === "#app" ||
            (pilot && hash !== "#wallet")
              ? "Business"
              : undefined
          }
          back={exit}
        />
        {intro && <Splash />}
      </Suspense>
    );
  const [, sid, target] = hash.split("/");
  return (
    <>
      {hash.startsWith("#shop/") ? (
        <Buyer key={hash} sid={sid} target={target} />
      ) : (
        <App key={hash} />
      )}
      {intro && <Splash />}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Root />);
