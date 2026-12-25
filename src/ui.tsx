import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Check,
  Copy,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  Store,
  ChartNoAxesCombined,
  ShieldCheck,
  Users,
  ChevronRight,
  ExternalLink,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { Entry, Token, qty, money, when, assets } from "./model";

export function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className="logo">
      <svg
        width="42"
        height="25"
        viewBox="0 0 84 40"
        fill="none"
        aria-label="Mintshade"
      >
        <path
          d="M18 1H35L54 39H37ZM49 1H66L84 39H67Z"
          fill="var(--fold,#057155)"
        />
        <path
          d="M0 39L18 1H35L17 39ZM31 39L49 1H66L48 39Z"
          fill="var(--edge,#13bd8b)"
        />
      </svg>
      {!small && <b>Mintshade</b>}
    </div>
  );
}
export function Splash() {
  return (
    <div className="splash">
      <Logo />
    </div>
  );
}
export function Coin({ token }: { token: Token }) {
  return (
    <span className={"coin " + token}>
      {token === "BNB" ? (
        <svg viewBox="0 0 32 32" width="100%" fill="currentColor">
          <path d="M6.8 11.7 16 2.5l9.2 9.2-3.4 3.4L16 9.3l-5.8 5.8ZM6.8 20.3 16 29.5l9.2-9.2-3.4-3.4L16 22.7l-5.8-5.8ZM2 16l3.4-3.4L8.8 16l-3.4 3.4ZM12.6 16l3.4-3.4 3.4 3.4-3.4 3.4Zm10.6 0 3.4-3.4L30 16l-3.4 3.4Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 32 32" width="100%" fill="white">
          <path d="M7 6h18v4H18v4h-4v-4H7zm7 7h4v13h-4z" />
          <ellipse
            cx="16"
            cy="15"
            rx="12"
            ry="2.4"
            fill="none"
            stroke="white"
            strokeWidth="1.2"
          />
        </svg>
      )}
      {token === "ppUSDT" && <ShieldCheck size={17} />}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <article>
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  );
}
export function CopyBox({
  value,
  label = "Copy",
}: {
  value: string;
  label?: string;
}) {
  const [done, set] = useState(false);
  return (
    <div className="copy">
      <input
        aria-label="Shareable value"
        readOnly
        value={value}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button
        onClick={async (e) => {
          const input = e.currentTarget
            .previousElementSibling as HTMLInputElement;
          try {
            await navigator.clipboard.writeText(value);
          } catch {
            input?.select();
            if (!document.execCommand("copy")) return;
          }
          set(true);
          setTimeout(() => set(false), 1800);
        }}
      >
        {done ? <Check /> : <Copy />}
        {done ? "Copied" : label}
      </button>
    </div>
  );
}
export function Share({ url, label }: { url: string; label: string }) {
  return (
    <div className="stack">
      <div className="qr">
        <QRCodeSVG size={186} value={url} level="M" />
      </div>
      <strong className="center">{label}</strong>
      <CopyBox value={url} />
      <a className="button primary" href={url} target="_blank" rel="noopener">
        Open preview <ExternalLink />
      </a>
    </div>
  );
}
export function ActivityList({
  rows,
  hide,
  select,
}: {
  rows: Entry[];
  hide: boolean;
  select: (e: Entry) => void;
}) {
  return (
    <div className="rows">
      {rows.length === 0 && <p>No activity matches your filters.</p>}
      {rows.map((r) => {
        const Icon =
          (
            {
              Swap: ArrowLeftRight,
              Earn: ChartNoAxesCombined,
              Store,
              Payroll: Users,
              Sent: ArrowUpRight,
            } as Record<string, typeof Store>
          )[r.kind] || ArrowDownLeft;
        return (
          <button className="transaction" key={r.id} onClick={() => select(r)}>
            <span className={"round " + (r.amount > 0 ? "positive" : "")}>
              <Icon />
            </span>
            <span className="grow">
              <b>{r.title}</b>
              <small>{r.detail}</small>
            </span>
            <span className="date">{when(r.time)}</span>
            <span className="chip">
              {r.shield && <ShieldCheck />}
              {r.shield ? "Private" : "Public"}
            </span>
            <span className="right">
              <b className={r.amount > 0 ? "green" : ""}>
                {hide
                  ? "••••"
                  : (r.amount > 0 ? "+" : "−") + qty(Math.abs(r.amount))}{" "}
                {r.token}
              </b>
              <small>Completed</small>
            </span>
            <ChevronRight className="faint" />
          </button>
        );
      })}
    </div>
  );
}
export function Field({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  return (
    <label className="field">
      <span>{name}</span>
      {children}
    </label>
  );
}
export function TokenSelect({
  value,
  onChange,
}: {
  value: Token;
  onChange: (s: Token) => void;
}) {
  return (
    <select
      aria-label="Asset"
      value={value}
      onChange={(e) => onChange(e.target.value as Token)}
    >
      {assets.map((a) => (
        <option key={a}>{a}</option>
      ))}
    </select>
  );
}
export function Line({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="between line">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}
export function exportRows(rows: Entry[]) {
  const data = [
    ["ID", "Time", "Action", "Amount", "Asset", "Privacy", "Mode"],
    ...rows.map((r) => [
      r.id,
      new Date(r.time).toISOString(),
      r.title,
      r.amount,
      r.token,
      r.shield ? "Private" : "Public",
      "Demo",
    ]),
  ]
    .map((line) =>
      line
        .map(
          (s) =>
            '"' +
            (typeof s === "string" && /^[=+@\-\s]/.test(s) ? "'" : "") +
            String(s).replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([data], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "mintshade-demo.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
const ranges = ["1D", "1W", "1M", "1Y", "All"];
const days = [1, 7, 30, 365, 600];
export function Chart({ total, hide }: { total: number; hide: boolean }) {
  const [period, setPeriod] = useState(2),
    [hover, setHover] = useState<number>();
  const offsets = [
    0, 2, 1, 4, 5, 4, 7, 7, 8, 6, 9, 12, 12, 16, 17, 14, 12, 14, 11, 10, 9, 10,
    11, 12, 15, 14, 18, 21, 21, 24, 25, 24, 27, 26, 26, 23, 25, 22, 21, 20, 21,
    17, 18, 19, 22, 22, 24, 27, 30, 29, 31, 33, 32, 32, 30, 31, 34, 33, 36, 39,
    39, 43, 44, 42, 41, 40, 37, 39, 38, 37, 40, 42, 42, 45, 44, 46, 48, 48, 47,
    49, 51, 50, 52, 51, 54,
  ];
  const gain = [236.58, 832.24, 2864.72, 8251.36, 16650][period];
  const data = offsets.map(
    (v, i) =>
      total -
      gain +
      (gain *
        (v +
          3 *
            Math.sin((i * (period + 2)) / 17) *
            Math.sin((i * Math.PI) / 84))) /
        54,
  );
  const date = (i: number) =>
    new Date(
      Date.now() - ((84 - i) * days[period] * 86400000) / 84,
    ).toLocaleString(
      "en-US",
      period === 0
        ? { hour: "numeric" }
        : period > 2
          ? { month: "short", year: period === 4 ? "2-digit" : undefined }
          : { month: "short", day: "numeric" },
    );
  const x = (i: number) => (i / 84) * 620,
    y = (i: number) => 147 - (132 * (data[i] - total + gain)) / gain;
  const points = data.map((_, i) => x(i) + "," + y(i)).join(" ");
  const h = hover ?? 84;
  return (
    <section className="panel chart">
      <div className="between">
        <h2>Balance history</h2>
        <div className="segments">
          {ranges.map((r, i) => (
            <button
              key={r}
              className={period === i ? "active" : ""}
              onClick={() => setPeriod(i)}
            >
              {r}
            </button>
          ))}
        </div>
      </div>
      <div
        className="graph"
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(
            Math.max(
              0,
              Math.min(84, Math.round(((e.clientX - r.x) * 84) / r.width)),
            ),
          );
        }}
        onPointerLeave={() => setHover(undefined)}
      >
        <svg
          viewBox="0 0 620 166"
          preserveAspectRatio="none"
          width="100%"
          height="100%"
        >
          <defs>
            <linearGradient id="growth" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#16c98f" stopOpacity=".24" />
              <stop offset="1" stopColor="#16c98f" stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[18, 61, 104, 147].map((v) => (
            <path
              key={v}
              d={"M0 " + v + "H620"}
              stroke="#e5ebe8"
              strokeDasharray="4 4"
            />
          ))}
          <polygon
            points={"0,166 " + points + " 620,166"}
            fill="url(#growth)"
          />
          <polyline
            points={points}
            fill="none"
            stroke="#0ba879"
            strokeWidth="2.6"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
          {hover !== undefined && (
            <path
              d={"M" + x(h) + " 0 V166"}
              strokeDasharray="4 3"
              stroke="#099974"
            />
          )}
        </svg>
        <i
          style={{ left: (h / 84) * 100 + "%", top: (y(h) / 166) * 100 + "%" }}
        />
        {hover !== undefined && (
          <span
            className="tip"
            style={{ left: Math.max(16, Math.min(84, (h / 84) * 100)) + "%" }}
          >
            {date(h)} · {hide ? "••••" : money(data[h])}
          </span>
        )}
      </div>
      <div className="between axis">
        {[0, 17, 34, 50, 67, 84].map((i) => (
          <span key={i}>{date(i)}</span>
        ))}
      </div>
    </section>
  );
}
