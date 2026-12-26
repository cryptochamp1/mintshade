import { useState } from "react";
import { ShieldCheck, Wallet } from "lucide-react";
import { formatUnits } from "viem";
import { type PublicWallet } from "./publicPayment";
import {
  type Checkout,
  type Status,
  service,
  rememberSubmission,
} from "./settlement";
import { id } from "./model";
import { Line, Modal } from "./ui";
import "./checkout.css";

export type Preferences = {
  acceptPublic?: boolean;
  settle?: "USDT" | "ppUSDT";
};
export function Methods({
  value,
  onChange,
  disabled,
}: {
  value: Preferences;
  onChange: (p: Preferences) => void;
  disabled: boolean;
}) {
  return (
    <div className="stack pay-choice">
      <h3>Preferred balance</h3>
      <Options
        disabled={disabled}
        standard={value.settle === "USDT"}
        choose={(standard) =>
          onChange({ ...value, settle: standard ? "USDT" : "ppUSDT" })
        }
      />
      <label className="accept-standard">
        <input
          type="checkbox"
          disabled={disabled}
          checked={!!value.acceptPublic}
          onChange={(e) =>
            onChange({ ...value, acceptPublic: e.target.checked })
          }
        />
        Let buyers pay with standard USDT too
      </label>
      <small>
        {value.acceptPublic
          ? "This link shares your public wallet address. Standard payments are visible on BNB Chain. "
          : "Only private payments are accepted. "}
        {value.settle === "USDT"
          ? "Redeem private receipts in Treasury. Exits are public and require BNB."
          : value.acceptPublic
            ? "Move standard receipts into private shares in Treasury. Minimum 10 shares, plus BNB gas."
            : ""}
      </small>
    </div>
  );
}
export function Options({
  standard,
  choose,
  disabled,
}: {
  standard: boolean;
  choose: (v: boolean) => void;
  disabled: boolean;
}) {
  return (
    <div className="pay-options">
      {[true, false].map((v) => (
        <button
          key={String(v)}
          type="button"
          aria-pressed={standard === v}
          disabled={disabled}
          onClick={() => choose(v)}
        >
          {v ? <Wallet /> : <ShieldCheck />}
          <span>
            {v ? "USDT" : "Private USDT"}
            <small>{v ? "Wallet" : "ppUSDT"}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

type Review = { fragment: string; send: () => Promise<string>; cost: bigint };
export function StandardPayment({
  link,
  details,
  wallet,
  busy,
  task,
  update,
}: {
  link: Checkout;
  details?: string;
  wallet: PublicWallet;
  busy: boolean;
  task: (label: string, fn: () => Promise<void>) => Promise<void>;
  update: (s: Status) => void;
}) {
  const [review, set] = useState<Review>();
  async function confirm() {
    if (!review || busy) return;
    set(undefined);
    if (
      link.currentFragment !== review.fragment ||
      location.hash !== "#pay/" + link.fragment ||
      link.deadline - Date.now() < 30000
    )
      throw Error("Quote changed or expiring. Review a fresh quote.");
    const attempt = id();
    const locked = await service(link, "reserve", {
      attempt,
      publicPayment: true,
      details,
    });
    update(locked);
    if (locked.status !== "Reserved")
      throw Error("This invoice is unavailable.");
    try {
      const hash = await review.send();
      await rememberSubmission(link, hash);
      update(await service(link, "submit", { attempt, publicHash: hash }));
    } catch {
      throw Error(
        "Payment reserved. Check your wallet history before taking action. Never send twice. If canceled, ask the merchant for help.",
      );
    }
  }
  return (
    <section className="panel stack standard-pay">
      <Line
        label="From"
        value={wallet.account.slice(0, 6) + "…" + wallet.account.slice(-4)}
      />
      <Line
        label="To"
        value={link.payTo!.slice(0, 6) + "…" + link.payTo!.slice(-4)}
      />
      <button
        className="primary"
        disabled={busy}
        onClick={() =>
          task("Checking balance and gas", async () =>
            set({
              ...(await wallet.prepare(link)),
              fragment: link.currentFragment,
            }),
          )
        }
      >
        Review {link.price} USDT
      </button>
      {review && (
        <Modal title="Review USDT payment" close={() => set(undefined)}>
          <div className="stack standard-pay">
            <h2>{link.price} USDT</h2>
            <Line label="Network" value="BNB Smart Chain" />
            <Line
              label="Estimated gas"
              value={formatUnits(review.cost, 18) + " BNB"}
            />
            <small>From {wallet.account}</small>
            <small>To {link.payTo}</small>
            <p>
              Public transfer with an invoice reference. Check the recipient and
              amount in your wallet. Confirming reserves this order. Payment is
              irreversible.
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => task("Confirm in your wallet", confirm)}
            >
              Confirm on BNB Chain
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
