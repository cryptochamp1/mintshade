import type { PaymentRequest } from "@0xbow/privacy-pools-v2-sdk";
import { formatUnits, parseUnits } from "viem";

export const native = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
export const share = "0x6C17bE9c864254CA4b2d36223f31AdE94B4d64c2";
export const usdt = "0x55d398326f99059fF775485246999027B3197955";
export const tokens = { BNB: native, ppUSDT: share } as const;
export const router = "0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16";

const hex = /^0x[0-9a-fA-F]{1,64}$/;
const field = /^0x[0-9a-fA-F]{64}$/;
export function requestDeadline(r: Pick<PaymentRequest, "expiresAt">) {
  if (typeof r.expiresAt !== "string" || !hex.test(r.expiresAt))
    throw Error("Missing or invalid payment deadline. Ask for a new link.");
  const deadline = Number(BigInt(r.expiresAt));
  if (!Number.isSafeInteger(deadline) || deadline <= 0 || deadline > 8.64e15)
    throw Error("Invalid payment deadline. Ask for a new link.");
  return deadline;
}

export function assertRequestLive(r: PaymentRequest) {
  if (Date.now() >= requestDeadline(r))
    throw Error("Payment request expired. Ask the seller for a new link.");
}

// Explicit projection: the session snapshot also contains private request material.
function publicRequest(
  r: PaymentRequest,
  allowExpired: boolean,
): PaymentRequest {
  const {
    paymentId,
    noteAddressHashes,
    amount,
    tokenId,
    tag,
    paymentPubKey,
    expiresAt,
  } = r;
  if (
    (tokenId !== native && tokenId !== share) ||
    !Array.isArray(noteAddressHashes) ||
    !noteAddressHashes.length ||
    noteAddressHashes.length > 5 ||
    ![paymentId, tag, paymentPubKey, ...noteAddressHashes].every(
      (v) => typeof v === "string" && field.test(v) && BigInt(v) > 0n,
    ) ||
    new Set(noteAddressHashes.map((v) => v.toLowerCase())).size !==
      noteAddressHashes.length ||
    typeof amount !== "string" ||
    !hex.test(amount) ||
    BigInt(amount) <= 0n
  )
    throw Error("Invalid payment link.");
  if (allowExpired) requestDeadline(r);
  else assertRequestLive(r);
  return {
    paymentId,
    noteAddressHashes,
    amount,
    tokenId,
    tag,
    paymentPubKey,
    expiresAt,
  };
}

export function encodeRequest(r: PaymentRequest) {
  return btoa(JSON.stringify(publicRequest(r, false)))
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

export function decodeRequest(
  raw: string,
  allowExpired = false,
): PaymentRequest {
  if (raw.length > 8000 || !/^[a-zA-Z0-9_-]+={0,2}$/.test(raw))
    throw Error("Invalid payment link.");
  let r;
  try {
    r = JSON.parse(atob(raw.replaceAll("-", "+").replaceAll("_", "/")));
  } catch {
    throw Error("Invalid payment link.");
  }
  if (!r || typeof r !== "object") throw Error("Invalid payment link.");
  return publicRequest(r, allowExpired);
}

export function units(amount: string) {
  if (!/^\d{1,60}(\.\d{1,18})?$/.test(amount) || parseUnits(amount, 18) <= 0n)
    throw Error("Enter a positive amount with up to 18 decimals.");
  const value = parseUnits(amount, 18);
  if (value >= 2n ** 256n) throw Error("Amount out of range.");
  return value;
}

// The wrapper rounds previewDeposit down. Check the actual router's reverse
// quote at the same block, including its rounding, before fixing a share price.
export async function invoiceShares(
  price: bigint,
  previewDeposit: (value: bigint) => Promise<bigint>,
  quoteWithdraw: (shares: bigint) => Promise<bigint>,
) {
  let shares = await previewDeposit(price);
  if (shares <= 0n) throw Error("Invoice is too small for ppUSDT.");
  for (let i = 0; i < 3; i++) {
    const value = await quoteWithdraw(shares);
    if (value >= price) return shares;
    if (value <= 0n) break;
    shares = (price * shares + value - 1n) / value;
  }
  throw Error(
    "Unable to confirm the USDT value of these shares. Refresh the quote.",
  );
}

type NoteLike = {
  isOwned: boolean;
  status: string;
  tokenId: string;
  value: string;
};
export function selectNote<T extends NoteLike>(
  notes: T[],
  token: keyof typeof tokens,
  amount: bigint,
) {
  let largest: T | undefined;
  let sum = 0n;
  for (const n of notes) {
    if (
      !n.isOwned ||
      n.status !== "ACTIVE" ||
      n.tokenId.toLowerCase() !== tokens[token].toLowerCase()
    )
      continue;
    sum += BigInt(n.value);
    if (!largest || BigInt(n.value) > BigInt(largest.value)) largest = n;
  }
  if (!largest || sum < amount)
    throw Error(
      "Insufficient active " +
        token +
        ". Sync notes and check screening status.",
    );
  if (BigInt(largest.value) < amount)
    throw Error(
      "Your balance is split across notes. The largest active note holds " +
        formatUnits(BigInt(largest.value), 18) +
        " " +
        token +
        " before fees. Use a smaller payment or fund one larger note.",
    );
  return largest;
}

type RelayQuote = {
  feeAmount: string;
  feeCommitment: { feeAmount: string; expiration: number; asset: string };
};
export function verifyFee(
  quote: RelayQuote,
  available: bigint,
  amount: bigint,
  token: keyof typeof tokens,
) {
  const signed = quote.feeCommitment;
  const fee = BigInt(signed.feeAmount);
  if (
    fee < 0n ||
    BigInt(quote.feeAmount) !== fee ||
    signed.asset.toLowerCase() !== tokens[token].toLowerCase()
  )
    throw Error("Unexpected relayer fee or asset. Refresh the quote.");
  if (
    !Number.isSafeInteger(signed.expiration) ||
    signed.expiration <= Date.now()
  )
    throw Error("Relay quote expired. Review again for a fresh quote.");
  if (amount + fee > available)
    throw Error(
      "One note must cover " +
        formatUnits(amount + fee, 18) +
        " " +
        token +
        " including the relay fee. The largest note holds " +
        formatUnits(available, 18) +
        " " +
        token +
        ". Reduce the amount or fund a larger note.",
    );
  return fee;
}

export function confirmedHash(receipt: { status: boolean; txHash: string }) {
  if (!receipt.status)
    throw Error(
      "Transaction reverted on BNB Chain. Inspect your wallet history before retrying.",
    );
  return receipt.txHash;
}
