import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  BarChart3,
  Building2,
  ChevronDown,
  CircleHelp,
  Coins,
  Eye,
  EyeOff,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  Menu,
  Package,
  PanelLeft,
  ReceiptText,
  RefreshCw,
  ScanLine,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
  TrendingUp,
  Users,
  UsersRound,
  Wallet,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { Logo, Modal } from "./ui";
import "./workspace.css";

export function Network() {
  return (
    <span className="network-label">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#f3ba2f" />
        <path
          fill="white"
          d="M9.7 13.4 16 7.1l6.3 6.3-2.3 2.3-4-4-4 4ZM9.7 18.6 16 24.9l6.3-6.3-2.3-2.3-4 4-4-4ZM6.1 16l2.3-2.3 2.3 2.3-2.3 2.3Zm15.2 0 2.3-2.3 2.3 2.3-2.3 2.3ZM13.6 16 16 13.6l2.4 2.4-2.4 2.4Z"
        />
      </svg>
      BNB <span>Smart</span> Chain <b>Mainnet</b>
    </span>
  );
}

export function Welcome({
  children,
  action,
}: {
  children: ReactNode;
  action: ReactNode;
}) {
  const [help, setHelp] = useState(false);
  return (
    <main className="live welcome">
      <div className="welcome-brand">
        <Logo />
        {action}
      </div>
      <div className="welcome-stage">
        <div className="welcome-art" aria-hidden="true"></div>
        <div className="welcome-message">
          <h1>
            Private payments.
            <br />
            <em>Built for business.</em>
          </h1>
          <p>
            Send invoices, collect stablecoins, and manage your private wallet
            in one place.
          </p>
        </div>
        <div className="welcome-credit">
          <ShieldCheck />
          Powered by Privacy Pools v2
        </div>
      </div>
      <div className="welcome-side">
        <div className="welcome-form">{children}</div>
        <div className="welcome-base">
          <Network />
          <button className="link" onClick={() => setHelp(true)}>
            <CircleHelp />
            Sign-in help
          </button>
        </div>
      </div>
      {help && (
        <Modal title="Signing in safely" close={() => setHelp(false)}>
          <div className="stack">
            {import.meta.env.VITE_PRIVY_APP_ID && (
              <>
                <h3>Use your email</h3>
                <p>
                  Privy opens an embedded wallet for this email. Use the same
                  email each time. Enter only the latest code here and never
                  share it.
                </p>
              </>
            )}
            <h3>Connect an existing wallet</h3>
            <p>
              Use a compatible wallet extension or a wallet browser on BNB Smart
              Chain. Choose the same account on every visit. Mintshade never
              asks for your seed phrase.
            </p>
            <h3>Protect your records</h3>
            <p>
              Your wallet unlocks encrypted data on this device. Before
              switching devices, export a backup in Recovery. Sign in with the
              same wallet to restore it.
            </p>
          </div>
        </Modal>
      )}
    </main>
  );
}

type Item = [string, LucideIcon];
const groups: [string, Item[]][] = [
  [
    "Workspace",
    [
      ["Business", LayoutDashboard],
      ["Orders", ReceiptText],
      ["Products", Package],
      ["Customers", Users],
      ["Reports", BarChart3],
    ],
  ],
  [
    "Finance",
    [
      ["Wallet", Wallet],
      ["Payroll", HandCoins],
      ["Treasury", Building2],
    ],
  ],
  [
    "Tools",
    [
      ["Copilot", Sparkles],
      ["Privacy Center", ShieldCheck],
      ["Recovery", KeyRound],
      ["Team & API", UsersRound],
    ],
  ],
];
export const walletItems: Item[] = [
  ["Deposit", ArrowDownLeft],
  ["Send", Send],
  ["Request", ScanLine],
  ["Swap", ArrowLeftRight],
  ["Earn", TrendingUp],
  ["Withdraw", ArrowUpRight],
  ["Redeem", Coins],
];
export function WalletActions({
  mode,
  go,
  busy,
  pay,
}: {
  mode: string;
  go: (mode: string) => void;
  busy: boolean;
  pay?: boolean;
}) {
  const actions: Item[] = pay
    ? [["Pay", WalletCards], ...walletItems]
    : !mode
      ? [...walletItems, ["Products", Package]]
      : walletItems;
  return (
    <nav className="tabs wallet-nav" aria-label="Wallet actions">
      {actions.map(([key, Icon]) => (
        <button
          key={key}
          data-extra={key === "Products" || undefined}
          type="button"
          className={mode === key ? "selected" : ""}
          disabled={busy}
          aria-current={mode === key ? "page" : undefined}
          onClick={() => go(key)}
        >
          <Icon />
          {key}
        </button>
      ))}
    </nav>
  );
}
const labels: Record<string, string> = {
  Business: "Overview",
  Request: "Payment request",
  Recovery: "Backup & recovery",
};
export function Workspace({
  mode,
  busy,
  go,
  lock,
  details,
  expanded,
  address,
  children,
  store,
  due,
  toggle,
  masked,
  invoice,
  sync,
}: {
  mode: string;
  busy: boolean;
  go: (next: string) => void;
  lock: () => void;
  details: () => void;
  expanded: boolean;
  address: string;
  children: ReactNode;
  store?: string;
  due: number;
  toggle: () => void;
  masked: boolean;
  invoice: boolean;
  sync?: () => void;
}) {
  const [more, open] = useState(false);
  const [compact, collapse] = useState(false);
  const wallet = !invoice && walletItems.some(([k]) => k === mode);
  const title = invoice ? "Private invoice" : labels[mode] || mode;
  const navigate = (k: string) => {
    open(false);
    go(k);
  };
  const item = ([k, Icon]: Item) => {
    const current =
      mode === k || (wallet && k === "Wallet") || (invoice && k === "Orders");
    return (
      <button
        key={k}
        type="button"
        aria-current={current ? "page" : undefined}
        disabled={busy}
        onClick={() => navigate(k)}
        title={labels[k] || k}
        aria-label={labels[k] || k}
      >
        <Icon />
        <span>{labels[k] || k}</span>
        {k === "Customers" && due > 0 && <small>{due}</small>}
      </button>
    );
  };
  const navigation = (
    <nav aria-label="All destinations" className="rail-nav">
      {groups.map(([name, items]) => (
        <div key={name}>
          <h3>{name}</h3>
          {items.map(item)}
        </div>
      ))}
    </nav>
  );
  const exit = (
    <button
      type="button"
      title="Lock & exit"
      aria-label="Lock & exit"
      disabled={busy}
      onClick={lock}
      className="rail-exit"
    >
      <LockKeyhole />
      <span>Lock &amp; exit</span>
    </button>
  );
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [mode]);
  return (
    <main className={"live studio" + (compact ? " rail-small" : "")}>
      <div className="studio-rail">
        <div className="rail-brand">
          <Logo />
          <button
            className="icon"
            aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => collapse(!compact)}
          >
            <PanelLeft />
          </button>
        </div>
        {navigation}
        {exit}
      </div>
      <div className="studio-body">
        <div className="studio-bar">
          <div className="bar-business">
            <div className="business-mark">
              <Store />
            </div>
            <b>{store && !masked ? store : "Merchant workspace"}</b>
          </div>
          <div className="bar-brand">
            <Logo />
          </div>
          <div className="bar-tools">
            <Network />
            <button
              className="icon"
              aria-label={masked ? "Show amounts" : "Hide amounts"}
              title={masked ? "Show amounts" : "Hide amounts"}
              onClick={toggle}
            >
              {masked ? <EyeOff /> : <Eye />}
            </button>
            <button
              className="address-button"
              disabled={busy}
              aria-label={
                wallet
                  ? "View connected wallet"
                  : expanded
                    ? "Close wallet details"
                    : "Show wallet details"
              }
              aria-expanded={wallet ? undefined : expanded}
              onClick={details}
            >
              <span className="account-gem" />
              {masked
                ? "Wallet"
                : address.slice(0, 6) + "…" + address.slice(-4)}
              {!wallet && <ChevronDown />}
            </button>
          </div>
        </div>
        <div className="studio-page">
          <div className="studio-title">
            <h1>{title}</h1>
            {sync && (
              <button disabled={busy} onClick={sync} className="sync-action">
                <RefreshCw /> Refresh records
              </button>
            )}
            {!sync && (
              <span className="mainnet-note">
                <LockKeyhole />
                Mainnet · Real funds
              </span>
            )}
          </div>
          {children}
        </div>
      </div>
      <nav className="studio-dock" aria-label="Quick navigation">
        {["Business", "Orders", "Wallet", "Copilot"].map((key) =>
          item(groups.flatMap(([, items]) => items).find(([k]) => k === key)!),
        )}
        <button onClick={() => open(true)} aria-expanded={more}>
          <Menu />
          More
        </button>
      </nav>
      {more && (
        <Modal title="Menu" close={() => open(false)}>
          <div className="mobile-menu">
            <Network />
            {navigation}
            {exit}
          </div>
        </Modal>
      )}
    </main>
  );
}
