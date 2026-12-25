import { formatUnits } from "viem";
import { share, units } from "./paymentTerms.ts";

export type PositionNote = {
  tokenId: string;
  status: string;
  value: string;
  isOwned: boolean;
};

// Only one active note can back a redemption in this version of the SDK.
export function earnPosition(notes: PositionNote[]) {
  let active = 0n,
    pending = 0n,
    largest = 0n;
  for (const n of notes) {
    if (!n.isOwned || n.tokenId.toLowerCase() !== share.toLowerCase()) continue;
    const value = BigInt(n.value);
    if (n.status === "ACTIVE") {
      active += value;
      if (value > largest) largest = value;
    } else if (n.status === "PENDING" || n.status === "INACTIVE") {
      pending += value;
    }
  }
  return { active, pending, largest };
}

export const minShares = 10n ** 19n;
export function enteredAmount(text: string) {
  try {
    return units(text);
  } catch {
    return 0n;
  }
}

// Indicative values only. The SDK sizes the actual deposit including fees
// and calculates the final redemption minimum when the user asks for review.
export function estimate(value: bigint, rate: bigint, redeem: boolean) {
  if (rate <= 0n) return;
  const one = 10n ** 18n;
  return redeem ? (value * rate) / one : (value * one) / rate;
}
export function display(value: bigint, digits = 4, minimum = 0) {
  const [whole, decimals = ""] = formatUnits(value, 18).split(".");
  const fraction = decimals
    .slice(0, digits)
    .replace(/0+$/, "")
    .padEnd(minimum, "0");
  if (value > 0n && whole === "0" && !Number(fraction))
    return "<0." + "0".repeat(digits - 1) + "1";
  return (
    BigInt(whole).toLocaleString("en-US") + (fraction ? "." + fraction : "")
  );
}
