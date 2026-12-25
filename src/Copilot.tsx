import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  BadgeCheck,
  ChartNoAxesCombined,
  ChevronDown,
  CircleHelp,
  Copy,
  Eye,
  FileText,
  HardDrive,
  Landmark,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  Store,
  Wallet,
} from "lucide-react";
import {
  type Draft,
  type Insights,
  advise,
  draftInvoice,
  neutralTitle,
  privacyHints,
  planTreasury,
  rejected,
  sensitive,
} from "./copilotEngine";
import {
  type Format,
  type Language,
  formats,
  languages,
  isReady,
  tagline,
  writeCopy,
} from "./copilotWriting";
import "./copilot.css";
export type { Draft, Insights } from "./copilotEngine";
type Props = {
  context: Insights;
  onNavigate: (page: string) => void;
  onInvoice: (draft: Draft) => void;
  onProduct: (draft: Draft) => void;
  onRecovery?: () => void;
  onToggleMask?: () => void;
};
type AssistantProps = { onApply: (draft: Draft) => void };
const example =
  "Invoice 800 USDT for a monthly retainer. Internal note: Project Fern.";
const dollars = (x: number) =>
  x.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + " USDT";
const safeInput = {
  autoComplete: "off",
  spellCheck: false,
  autoCorrect: "off",
  autoCapitalize: "off",
  "data-1p-ignore": "true",
  "data-lpignore": "true",
} as const;
export function PrivacyCheck({
  title,
  onChange,
  store,
}: {
  title: string;
  store?: string;
  onChange: (text: string) => void;
}) {
  if (!title.trim()) return null;
  const warnings = privacyHints(title),
    safe = neutralTitle(title);
  return (
    <div
      className={"ms-assist ms-exposure" + (warnings.length ? " caution" : "")}
    >
      <strong>
        <Eye /> Visible to anyone with the link
      </strong>
      <p>
        {store
          ? "Store name, title, amount, expiry and any delivered file."
          : "Title, amount, expiry and any delivered file."}{" "}
        Share it privately.
      </p>
      {warnings.length > 0 && <small>{warnings.join(" ")}</small>}
      {title.trim() !== safe && (
        <button type="button" className="link" onClick={() => onChange(safe)}>
          Use “{safe}”
        </button>
      )}
    </div>
  );
}
function InvoiceTool({
  onApply,
  compact = false,
}: AssistantProps & { compact?: boolean }) {
  const [message, set] = useState("");
  const [result, preview] = useState<ReturnType<typeof draftInvoice>>();
  const [error, fail] = useState("");
  const danger = sensitive(message);
  function change(s: string) {
    set(s);
    preview(undefined);
    fail("");
  }
  function prepare() {
    try {
      const parsed = draftInvoice(message);
      set("");
      preview(parsed);
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  const d = result?.draft;
  return (
    <div className="ms-column">
      {!compact && (
        <div>
          <h2>Draft a private invoice</h2>
          <p>
            Write one amount in USDT. Add “Internal note” for a merchant-only
            reference.
          </p>
        </div>
      )}
      {!d && (
        <>
          <label className="field">
            <span>Billing instructions</span>
            <textarea
              {...safeInput}
              rows={3}
              maxLength={500}
              value={message}
              placeholder={example}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <small>
            Runs locally. Leave out contacts, payment links, secrets and wallet
            details.
          </small>
          {(danger || error) && (
            <p role="alert" className="ms-error">
              {danger ? rejected : error}
            </p>
          )}
          <div className="ms-actions">
            <button
              type="button"
              className="link"
              onClick={() => change(message ? "" : example)}
            >
              {message ? "Clear text" : "Try example"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={!message.trim() || danger}
              onClick={prepare}
            >
              <Sparkles />
              Prepare draft
            </button>
          </div>
        </>
      )}
      {result && d && (
        <>
          <section className="ms-cardlet">
            <small>Suggested buyer-facing title</small>
            <b>{d.title}</b>
            <div className="ms-row">
              <span>Amount</span>
              <b>{d.price ? dollars(d.price) : "Enter manually"}</b>
            </div>
            {d.due && (
              <div className="ms-row">
                <span>Due date</span>
                <b>{d.due}</b>
              </div>
            )}
            <div className="ms-row">
              <span>Delivery</span>
              <b>
                {d.delivery === "File"
                  ? "Attach a file in the editor"
                  : "Manual"}
              </b>
            </div>
          </section>
          {d.privateNote && (
            <label className="field">
              <span>Merchant-only note · omitted from link</span>
              <input
                {...safeInput}
                value={d.privateNote}
                maxLength={140}
                onChange={(e) =>
                  preview({
                    ...result,
                    draft: { ...d, privateNote: e.target.value },
                  })
                }
              />
            </label>
          )}
          {result.notices.map((n) => (
            <small className="ms-error" key={n}>
              {n}
            </small>
          ))}
          {sensitive(d.privateNote || "") && (
            <small className="ms-error">{rejected}</small>
          )}
          <small>
            Check the amount and delivery in the editor before requesting a
            quote. The source text has been cleared.
          </small>
          <div className="ms-actions">
            <button type="button" className="link" onClick={() => change("")}>
              Start over
            </button>
            <button
              type="button"
              className="primary"
              disabled={sensitive(d.privateNote || "")}
              onClick={() => {
                onApply(d);
                change("");
              }}
            >
              {compact ? "Apply to invoice" : "Review invoice"} <ArrowRight />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
export function DraftAssistant({ onApply }: AssistantProps) {
  const ref = useRef<HTMLDetailsElement>(null);
  return (
    <details className="ms-assist ms-inline" ref={ref}>
      <summary>
        <Sparkles /> Draft from a message <ChevronDown />
      </summary>
      <InvoiceTool
        compact
        onApply={(d) => {
          onApply(d);
          if (ref.current) ref.current.open = false;
        }}
      />
    </details>
  );
}

export function StoreTool({ onApply }: AssistantProps) {
  const [title, set] = useState("");
  const [format, choose] = useState<Format>("Design kit");
  const [lang, language] = useState<Language>("English");
  const [friendly, warm] = useState(true);
  const [ready, offer] = useState(false),
    [busy, start] = useState(false);
  const [intro, update] = useState(""),
    [message, notify] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    let alive = true;
    isReady().then((v) => {
      if (alive) offer(v);
    });
    return () => {
      alive = false;
      request.current?.abort();
    };
  }, []);
  let copy = "";
  try {
    copy = writeCopy(title, format, lang, friendly);
  } catch {}
  const desc = copy
    ? [intro, copy].filter(Boolean).join(" ").slice(0, 440)
    : "";
  function reset() {
    request.current?.abort();
    request.current = null;
    start(false);
    update("");
    notify("");
  }
  async function generate() {
    reset();
    start(true);
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const result = await tagline(format, lang, controller.signal);
      if (!controller.signal.aborted) update(result);
    } catch {
      if (request.current === controller)
        notify("Tagline unavailable. The template is ready.");
    } finally {
      clearTimeout(timer);
      if (request.current === controller) start(false);
    }
  }
  return (
    <div className="ms-column">
      <div>
        <h2>Write a store listing</h2>
        <p>
          Keep the product name and localize the description. Check every public
          claim before publishing.
        </p>
      </div>
      <label className="field">
        <span>Public product name</span>
        <input
          {...safeInput}
          value={title}
          maxLength={72}
          placeholder="Studio identity kit"
          onChange={(e) => {
            reset();
            set(e.target.value);
          }}
        />
      </label>
      {title.trim() && !copy && <small className="ms-error">{rejected}</small>}
      <div className="ms-duo">
        <label className="field">
          <span>Product type</span>
          <select
            value={format}
            onChange={(e) => {
              reset();
              choose(e.target.value as Format);
            }}
          >
            {Object.keys(formats).map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Language</span>
          <select
            value={lang}
            onChange={(e) => {
              reset();
              language(e.target.value as Language);
            }}
          >
            {Object.keys(languages).map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="ms-actions">
        <label className="ms-choice">
          <input
            type="checkbox"
            checked={friendly}
            onChange={(e) => warm(e.target.checked)}
          />
          Friendly tone
        </label>
        {ready && (
          <button type="button" disabled={busy || !copy} onClick={generate}>
            <Sparkles />
            {busy ? "Writing…" : "Add local AI tagline"}
          </button>
        )}
      </div>
      <small>
        {ready
          ? "Optional browser AI receives only the menu choices for product type and language."
          : "Offline templates available. Optional browser AI needs an installed on-device model."}
      </small>
      {desc && (
        <div className="ms-cardlet">
          <small>Public preview · {lang}</small>
          <p>{desc}</p>
        </div>
      )}
      <div className="ms-actions">
        <button
          type="button"
          disabled={!desc}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(desc);
              notify("Copied public description.");
            } catch {
              notify("Select the preview above to copy it manually.");
            }
          }}
        >
          <Copy />
          Copy
        </button>
        <button
          type="button"
          className="primary"
          disabled={!desc || busy}
          onClick={() => onApply({ title: title.trim(), desc })}
        >
          Review product <ArrowRight />
        </button>
      </div>
      {message && <small role="status">{message}</small>}
    </div>
  );
}
const businessQuestions = [
  "Revenue in the last 30 days",
  "Orders awaiting delivery",
  "How many orders?",
  "Open invoices",
  "Total refunds",
  "Wallet balances",
];
const problems = [
  "My payment is missing",
  "Payment attempt locked",
  "Quote expired",
  "Insufficient balance",
  "Restore backup",
  "Connect wallet",
  "What stays private?",
  "How does yield work?",
  "How do swaps work?",
  "Withdraw or redeem?",
];
type PanelProps = Pick<Props, "context" | "onNavigate">;
function Queries({
  context,
  onNavigate,
  help,
}: { help: boolean } & PanelProps) {
  const [q, set] = useState(""),
    [asked, ask] = useState("");
  const answer = asked ? advise(asked, context, help) : undefined;
  const askNow = (value: string) => {
    ask(value);
    set("");
  };
  return (
    <div className="ms-column">
      <div>
        <h2>{help ? "Troubleshoot a payment" : "Ask about your business"}</h2>
        <p>
          {help
            ? "Describe a symptom in a few words. Leave out wallet details and credentials."
            : "Ask about totals, order counts or delivery status. Figures come from this workspace."}
        </p>
      </div>
      <div className="ms-suggestions">
        {(help ? problems : businessQuestions)
          .filter((q) => !context.live || q !== "Total refunds")
          .map((prompt) => (
            <button type="button" key={prompt} onClick={() => askNow(prompt)}>
              {prompt}
            </button>
          ))}
      </div>
      <label className="field">
        <span>{help ? "What went wrong?" : "Your question"}</span>
        <input
          {...safeInput}
          maxLength={220}
          value={q}
          onChange={(e) => {
            set(e.target.value);
            ask("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (q.trim() && !sensitive(q)) askNow(q);
            }
          }}
          placeholder={
            help ? "Payment still pending" : "Total sales in the last 7 days"
          }
        />
      </label>
      {sensitive(q) && (
        <small className="ms-error" role="alert">
          {rejected}
        </small>
      )}
      <button
        type="button"
        className="primary"
        disabled={!q.trim() || sensitive(q)}
        onClick={() => askNow(q)}
      >
        {help ? "Find guidance" : "Ask Copilot"}
      </button>
      {answer && (
        <div className="ms-cardlet" role="status">
          <small>
            {help
              ? "Local guidance"
              : context.live
                ? "Private workspace"
                : "Demo workspace"}
          </small>
          <strong>{answer.heading}</strong>
          <p>{answer.body}</p>
          <button
            type="button"
            className="link"
            onClick={() => onNavigate(answer.page)}
          >
            Open {answer.page} <ArrowRight />
          </button>
        </div>
      )}
    </div>
  );
}
function Treasury({ context: c, onNavigate }: PanelProps) {
  const [reserve, change] = useState(""),
    [outgo, plan] = useState("");
  if (c.hide)
    return (
      <p>
        Balances are hidden. Unhide them in your workspace to use the treasury
        planner.
      </p>
    );
  const inputs = [reserve, outgo];
  const planResult = planTreasury(c, reserve, outgo);
  if (!planResult)
    return (
      <button type="button" onClick={() => onNavigate("Wallet")}>
        Sync wallet balances
      </button>
    );
  const { balance, unit, shortfall, remaining, decimals } = planResult;
  return (
    <div className="ms-column">
      <div>
        <h2>{c.live ? "Plan your share reserve" : "Plan your cash reserve"}</h2>
        <p>
          {c.live
            ? "Use active shielded ppUSDT shares. Get a current redemption quote in Treasury before budgeting in USDT."
            : "See how much USDT would remain after upcoming expenses."}{" "}
          This calculator never moves funds.
        </p>
      </div>
      <div className="ms-row">
        <span>{c.live ? "Active shares" : "USDT balance"}</span>
        <b>{balance}</b>
      </div>
      <div className="ms-duo">
        {[
          "Reserve (" + unit + ")",
          (c.live ? "Planned spending" : "Planned bills") + " (" + unit + ")",
        ].map((label, i) => (
          <label key={label} className="field">
            <span>{label}</span>
            <input
              inputMode="decimal"
              value={inputs[i]}
              placeholder="0.00"
              onChange={(e) => (i ? plan : change)(e.target.value)}
            />
          </label>
        ))}
      </div>
      {!c.live && c.payrollUSDT !== undefined && (
        <button
          type="button"
          className="link"
          onClick={() => plan(c.payrollUSDT!.toFixed(2))}
        >
          Use planned payroll for bills
        </button>
      )}
      {remaining === undefined ? (
        <small className="ms-error">
          Enter non-negative amounts with up to {decimals} decimal places.
        </small>
      ) : (
        <div className="ms-cardlet" role="status">
          <small>
            {shortfall
              ? "Shortfall"
              : c.live
                ? "Shares remaining after reserves and spending"
                : "USDT remaining after reserves and bills"}
          </small>
          <strong>{remaining}</strong>
          {c.live ? (
            <p>
              Share value varies. Only active notes are counted. Gas, note size
              limits and relay fees may reduce what you can spend.
            </p>
          ) : (
            <p>
              Excludes gas, fees, BNB and{" "}
              {c.balances.ppUSDT.toLocaleString("en-US", {
                maximumFractionDigits: 6,
              })}{" "}
              ppUSDT shares. Shares have variable value and redemption risk.
            </p>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={() => onNavigate(c.live ? "Treasury" : "Wallet")}
      >
        {c.live ? "Open Treasury" : "Check wallet balances"} <ArrowRight />
      </button>
    </div>
  );
}
const tools = [
  ["Invoice", FileText],
  ["Store writer", Store],
  ["Ask business", ChartNoAxesCombined],
  ["Treasury", Landmark],
  ["Help", CircleHelp],
] as const;
function Intro({ privacy, live }: { privacy?: boolean; live?: boolean }) {
  const Icon = privacy ? ShieldCheck : Sparkles;
  return (
    <div className="ms-banner">
      <div className="ms-title">
        <span className="ms-icon">
          <Icon />
        </span>
        <div>
          <small>{live ? "Private wallet" : "Demo workspace"}</small>
          <h2>{privacy ? "Understand your privacy" : "Mintshade Copilot"}</h2>
        </div>
      </div>
      <span className="ms-badge">
        <HardDrive />
        On device
      </span>
    </div>
  );
}
export function Copilot({ context, onNavigate, onInvoice, onProduct }: Props) {
  const [tool, choose] = useState(0);
  return (
    <div className="ms-assist ms-page">
      <Intro live={context.live} />
      <div className="ms-choices">
        {tools.map(([label, Icon], i) => (
          <button
            type="button"
            key={label}
            aria-pressed={tool === i}
            onClick={() => choose(i)}
          >
            <Icon />
            {label}
          </button>
        ))}
      </div>
      <div className="ms-grid">
        <section className="panel">
          {tool === 0 ? (
            <InvoiceTool onApply={onInvoice} />
          ) : tool === 1 ? (
            <StoreTool onApply={onProduct} />
          ) : tool === 3 ? (
            <Treasury context={context} onNavigate={onNavigate} />
          ) : (
            <Queries
              key={tool}
              context={context}
              onNavigate={onNavigate}
              help={tool === 4}
            />
          )}
        </section>
        <section className="panel ms-rail ms-column">
          <h2>
            <ShieldCheck />
            Privacy by default
          </h2>
          <p>
            The local classifier suggests invoice titles and routes questions.
            Fixed rules extract amounts and calculate totals.
          </p>
          <div className="ms-feature">
            <LockKeyhole />
            <span>
              Copilot keeps prompts in memory on this page. It never needs a
              wallet signature, attachment or recovery phrase.
            </span>
          </div>
          <div className="ms-feature">
            <BadgeCheck />
            <span>
              Review every draft. Only you can issue an invoice, approve a
              transaction or publish a listing.
            </span>
          </div>
          <button type="button" onClick={() => onNavigate("Privacy Center")}>
            Open Privacy Center <ArrowRight />
          </button>
        </section>
      </div>
    </div>
  );
}
const routes = {
  "Payment link": [
    "The link holder sees the seller label, title, quoted price, requested asset and expiry. They can collect any released file.",
    "The order service can see order status, timing, connection data and encrypted file size. A link alone creates no blockchain transaction.",
    "Use a trusted private channel. Check the seller identity and order code separately. A forwarded link can expose the delivery.",
  ],
  "Private transfer": [
    "The seller can match the received note to the invoice. The payer knows the amount and payee details supplied in the link.",
    "An in-pool relayed transfer shields both wallet addresses and the amount from public observers. Timing, public hints, relay fees and note counts may still link activity.",
    "Keep invoices separate and share only the individual receipt required for support. Relayers and RPC providers can observe metadata.",
  ],
  Deposit: [
    "Funding a pool uses a public wallet. Vetting may delay availability.",
    "The chain shows the source, deposit asset, amount and timing. Public registration can also link an account to the protocol.",
    "Review screening and your recovery plan before depositing. A fresh deposit does not guarantee instant payment.",
  ],
  "Public exit": [
    "A beneficiary receives the public asset at the destination you select.",
    "The destination and amount are visible. Direct redemption can also expose the sender. A swap provider sees quote details.",
    "Double-check the network, recipient, minimum amount and any slippage. A public exit can reveal a business relationship.",
  ],
} as const;
export function PrivacyCenter({
  context: c,
  onNavigate,
  onRecovery,
  onToggleMask,
}: Props) {
  const [route, set] = useState<keyof typeof routes>("Payment link");
  const sync = c.lastSync
    ? new Date(c.lastSync).toLocaleString()
    : "No sync time available";
  const browserSecure = typeof window !== "undefined" && window.isSecureContext;
  const checks = [
    {
      title: "Screen visibility",
      detail: c.hide
        ? "Balances hidden in the workspace."
        : "Balances may be visible to nearby people.",
      cta: onToggleMask
        ? c.hide
          ? "Show balances"
          : "Hide balances"
        : "Wallet",
      go: onToggleMask ?? (() => onNavigate("Wallet")),
    },
    {
      title: "Encrypted backup",
      detail: c.backupVerified
        ? "Backup verification recorded. Renew it after new requests."
        : "Backup unconfirmed. Check your download and keep the password separately.",
      cta: onRecovery ? "Recovery" : "Wallet",
      go: onRecovery ?? (() => onNavigate("Wallet")),
    },
    {
      title: "Payment checks",
      detail: c.live
        ? sync + ". Verify before releasing an order."
        : "A demo checkout cannot confirm a private payment.",
      cta: "Private orders",
      go: () => onNavigate("Private orders"),
    },
  ];
  return (
    <div className="ms-assist ms-page">
      <Intro privacy live={c.live} />
      <div className="ms-grid">
        <section className="panel ms-column">
          <h2>Who can see what?</h2>
          <div className="ms-choices">
            {Object.keys(routes).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={route === k}
                onClick={() => set(k as keyof typeof routes)}
              >
                {k}
              </button>
            ))}
          </div>
          <div className="ms-column" aria-live="polite">
            {routes[route].map((text, i) => (
              <div
                key={text}
                className={i === 2 ? "ms-cardlet" : "ms-column ms-compact"}
              >
                <strong>
                  {
                    ["People involved", "Other observers", "Before continuing"][
                      i
                    ]
                  }
                </strong>
                <p>{text}</p>
              </div>
            ))}
          </div>
          <details>
            <summary>What does Copilot use?</summary>
            <p>
              Typed text and summary figures are processed locally. Copilot
              stores no prompt history. The optional installed browser writer
              receives a product category and language only. Never paste a
              payment link or wallet secret. Clearing the browser can erase
              recovery data.
            </p>
          </details>
        </section>
        <section className="panel ms-column">
          <h2>
            <Wallet />
            Safety checklist
          </h2>
          {checks.map((row) => (
            <div className="ms-check" key={row.title}>
              <strong>{row.title}</strong>
              <small>{row.detail}</small>
              <button type="button" className="link" onClick={row.go}>
                {row.cta}
                <ArrowRight />
              </button>
            </div>
          ))}
          <div className="ms-feature">
            <LockKeyhole />
            <small>
              {browserSecure
                ? "Secure browser context detected. Check the site address before signing."
                : "Use HTTPS or localhost for wallet operations."}
            </small>
          </div>
        </section>
      </div>
    </div>
  );
}
