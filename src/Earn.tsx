import { useState, useEffect, type ReactNode } from "react";
import { formatUnits, isAddress, zeroAddress } from "viem";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  Globe2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Wallet,
  Layers3,
} from "lucide-react";
import { readShareMetrics } from "./pool";
import {
  display,
  earnPosition,
  enteredAmount,
  estimate,
  minShares,
  type PositionNote,
} from "./earnPosition";
import "./earn.css";

type Metrics = Awaited<ReturnType<typeof readShareMetrics>>;
type Props = {
  redeem: boolean;
  go: (mode: string) => void;
  busy: boolean;
  masked: boolean;
  address: string;
  registered?: boolean;
  registerButton: ReactNode;
  synced?: number;
  readFailed: boolean;
  now: number;
  notes: PositionNote[];
  sync: () => void;
  amount: string;
  change: (amount: string) => void;
  recipient: string;
  to: (address: string) => void;
  onReview: () => void;
};

function ShareMark({ privateAsset = true }: { privateAsset?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={"share-mark" + (privateAsset ? " shielded" : "")}
    >
      <svg viewBox="0 0 32 32" fill="none">
        <path d="M7.5 8.5h17M16 9v16" stroke="currentColor" strokeWidth="4" />
        <ellipse
          cx="16"
          cy="15.5"
          rx="12"
          ry="2.5"
          stroke="currentColor"
          strokeWidth="1.15"
        />
      </svg>
    </span>
  );
}

export function Earn({
  redeem,
  go,
  busy,
  masked,
  address,
  registered,
  registerButton,
  synced,
  readFailed,
  now,
  notes,
  sync,
  amount,
  change,
  recipient,
  to,
  onReview,
}: Props) {
  const [metrics, setMetrics] = useState<Metrics>();
  const [refresh, reload] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setMetrics(undefined);
    readShareMetrics()
      .then((data) => {
        if (current) setMetrics(data);
      })
      .catch(() => {
        if (current) setMetrics(undefined);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [refresh]);
  const stale = metrics && now - metrics.observedAt >= 600_000;
  const rate = metrics && !stale ? enteredAmount(metrics.usdtPerShare) : 0n;
  const { active, pending, largest } = earnPosition(notes);
  const known = !!synced && !readFailed && now - synced < 600_000;
  const total = estimate(active, rate, true);
  const value = enteredAmount(amount);
  const preview = estimate(value, rate, redeem);
  const unit = redeem ? "ppUSDT" : "USDT";
  const validAddress =
    isAddress(recipient) && recipient.toLowerCase() !== zeroAddress;
  const invalid =
    amount && !value
      ? "Enter a positive amount with up to 18 decimals."
      : redeem && recipient && !validAddress
        ? "Enter a valid BNB Chain address."
        : redeem && known && value > largest
          ? largest === 0n
            ? "No active shares to redeem. Sync after receiving a payment or adding USDT."
            : "Use one active note. Lower the amount or choose Max."
          : !redeem &&
              value > 0n &&
              preview !== undefined &&
              preview < minShares
            ? "Increase the budget to cover at least 10 shares plus fees."
            : "";
  const canReview =
    !busy &&
    !invalid &&
    !!value &&
    !!registered &&
    !readFailed &&
    !!rate &&
    (!redeem || (known && validAddress && value <= largest));
  const hidden = "••••";
  const balanceText = masked
    ? hidden
    : !known
      ? readFailed
        ? "Unavailable"
        : "Sync to check"
      : total === undefined
        ? display(active, 6) + " ppUSDT"
        : display(total, 2, 2) + " USDT";
  return (
    <div className="earn-grid">
      <div className="earn-position">
        <section className="earn-hero" aria-label="Yield position">
          <svg
            className="earn-waves"
            viewBox="0 0 480 240"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {Array.from({ length: 26 }, (_, i) => (
              <path
                key={i}
                d={`M 90 ${295 - i * 3} C 240 ${290 - i * 8} 327 ${15 + i * 8} 515 ${-12 + i * 6}`}
              />
            ))}
          </svg>
          <div className="earn-brand">
            <ShareMark />
            USDT yield<span>Aave V3</span>
          </div>
          <div className="earn-worth">
            <span>
              {known && total === undefined
                ? "Active shares"
                : "Estimated position value"}
            </span>
            <strong>{balanceText}</strong>
            {known && total !== undefined && (
              <span>{masked ? hidden : display(active, 6)} ppUSDT active</span>
            )}
          </div>
          <div className="earn-apy">
            <TrendingUp />
            Variable APY
            <strong>
              {loading
                ? "Loading…"
                : !rate || metrics?.apyPercent == null
                  ? "Unavailable"
                  : metrics.apyPercent.toFixed(2) + "%"}
            </strong>
          </div>
        </section>
        <div className="earn-sync">
          <div>
            <strong>{known ? "Notes synced" : "Private balance"}</strong>
            <span>
              {known
                ? new Date(synced).toLocaleTimeString()
                : "Sync to check your shares"}
            </span>
          </div>
          <button disabled={busy} onClick={sync}>
            <RefreshCw /> Sync notes
          </button>
        </div>
        {known && !masked && pending > 0n && (
          <p className="earn-hint">
            {display(pending, 6)} ppUSDT pending or inactive. Only active shares
            can be redeemed.
          </p>
        )}
        {known && !masked && active > 0n && (
          <p className="earn-hint">
            Your ppUSDT already earns variable yield. You can pay privately
            without redeeming first.
          </p>
        )}
      </div>
      <section className="panel earn-form" aria-label="Manage USDT yield">
        <div className="earn-switch" role="group" aria-label="Earn action">
          <button
            aria-pressed={!redeem}
            disabled={busy}
            onClick={() => redeem && go("Earn")}
          >
            <ArrowDownLeft />
            Add USDT
          </button>
          <button
            aria-pressed={redeem}
            disabled={busy}
            onClick={() => !redeem && go("Redeem")}
          >
            <ArrowUpRight />
            Redeem to USDT
          </button>
        </div>
        <div className="earn-entry">
          <div className="earn-row">
            <label htmlFor="earn-amount">
              {redeem ? "Shares to redeem" : "USDT budget"}
            </label>
            {redeem && !masked && known && largest > 0n && (
              <button
                className="link"
                disabled={busy}
                onClick={() => change(formatUnits(largest, 18))}
              >
                Max
              </button>
            )}
          </div>
          <div className="earn-amount">
            <input
              key={unit}
              id="earn-amount"
              aria-label={"Amount · " + unit}
              disabled={busy}
              inputMode="decimal"
              placeholder="0.00"
              autoComplete="off"
              value={amount}
              onChange={(e) => change(e.target.value)}
            />
            <b>
              <ShareMark privateAsset={redeem} />
              {unit}
            </b>
          </div>
          <small>
            {redeem
              ? !known
                ? "Sync notes to check the redemption limit"
                : masked
                  ? "One active note per transaction"
                  : "Max per transaction · " + display(largest, 6) + " ppUSDT"
              : rate
                ? "Minimum · 10 shares (≈ " +
                  display(rate * 10n, 4) +
                  " USDT before fees)"
                : "Minimum · 10 ppUSDT shares"}
          </small>
        </div>
        {redeem && (
          <div className="earn-recipient">
            <div className="earn-row">
              <label htmlFor="earn-address">Recipient on BNB Chain</label>
              {!masked && (
                <button
                  className="link"
                  disabled={busy}
                  onClick={() => to(address)}
                >
                  <Wallet />
                  My wallet
                </button>
              )}
            </div>
            <textarea
              rows={2}
              id="earn-address"
              placeholder="0x…"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              value={recipient}
              onChange={(e) => to(e.target.value.trim())}
            />
          </div>
        )}
        <div className="earn-quote">
          <div className="earn-row">
            <span>Estimated before fees</span>
            <b aria-live="polite">
              {value && preview !== undefined
                ? "≈ " + display(preview, 6)
                : "—"}{" "}
              {redeem ? "USDT" : "ppUSDT"}
            </b>
          </div>
          <div className="earn-row">
            <span>USDT per ppUSDT</span>
            <b>{rate ? display(rate, 6) : "—"}</b>
          </div>
          <div className="earn-row">
            <span>Network fee</span>
            <b>Paid in BNB</b>
          </div>
          <div className="earn-row earn-refresh">
            <span>
              {loading
                ? "Checking rate…"
                : !rate
                  ? stale
                    ? "Rate expired"
                    : "Rate unavailable"
                  : "Rate at " +
                    new Date(metrics!.observedAt).toLocaleTimeString()}
            </span>
            <button
              className="link"
              disabled={loading || busy}
              onClick={() => reload((x) => x + 1)}
            >
              <RefreshCw />
              Refresh rate
            </button>
          </div>
        </div>
        <div className={"earn-notice" + (redeem ? " public-exit" : "")}>
          {redeem ? <Globe2 /> : <ShieldCheck />}
          <div>
            <b>{redeem ? "Public payout" : "Public deposit, private shares"}</b>
            <p>
              {redeem
                ? "Your wallet, recipient and payout will be public. Review the minimum USDT after 0.5% slippage."
                : "Approvals and funding are visible on-chain. New shares must pass screening before you can spend them."}
            </p>
          </div>
        </div>
        {invalid && (
          <p role="alert" className="earn-invalid">
            {invalid}
          </p>
        )}
        {redeem && known && !largest ? (
          <button
            className="primary"
            disabled={busy}
            onClick={() => go("Earn")}
          >
            Go to Add USDT
            <ArrowRight />
          </button>
        ) : registered === false ? (
          <div className="earn-register">
            <small>
              One-time wallet registration required. BNB gas applies.
            </small>
            {registerButton}
          </div>
        ) : (
          <button className="primary" disabled={!canReview} onClick={onReview}>
            {redeem ? "Review public redemption" : "Review deposit"}
            <ArrowRight />
          </button>
        )}
      </section>
      <details className="panel earn-info">
        <summary>
          <Layers3 />
          Yield details &amp; risks
          <ChevronDown />
        </summary>
        <p>
          Received ppUSDT already represents yield-bearing shares. The USDT
          value per share can change while your share count stays the same.
        </p>
        <p>
          The variable APY estimates Aave V3 supply yield after the wrapper fee.
          Returns are not guaranteed. Gas, liquidity, stablecoin and smart
          contract risks can affect your proceeds.
        </p>
        <p>
          Each redemption uses one active private note. If your shares are
          split, Max uses the largest note. Withdrawing ppUSDT directly sends
          shares instead of USDT.
        </p>
        {rate > 0n && metrics && (
          <small>BNB Chain · Block {metrics.block}</small>
        )}
      </details>
    </div>
  );
}
