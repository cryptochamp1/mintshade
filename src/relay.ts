import {
  PAYOUT_ROUTING_ABI,
  RELAY_SWAP_ROUTING_ABI,
  type FeeCommitment,
  type PaymentRequest,
  type PreparedSwapQuote,
  type RelayTransferParams,
  type RelayerInfo,
  type WithdrawalRelayerQuote,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  decodeAbiParameters,
  verifyTypedData,
  zeroAddress,
  type Address,
} from "viem";
import { native, tokens, usdt, verifyFee } from "./paymentTerms.ts";

// A transfer calls PoolVault directly from the relayer's signer wallet.
// Withdrawals go through PrivacyPoolRelay. Swaps use a separate RelaySwaps.
// See the official relayer's evm-config.service.ts processorAddress(op).
export const relayer = {
  url: "https://relayer-v2-prod-149184580131.us-east1.run.app",
  name: "0xbow",
  chainId: 56,
  chainType: "evm",
  status: "active",
  address: "0x9e2f1B234953F46c6091636290E9035618EA3C07",
  processorAddress: "0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461",
} as const satisfies RelayerInfo;
export const relaySwapsAddress = "0xd0395c08DD8eA7671a7A65bDca8E473e8E8260a8";

// The relayer's EIP-712 domain uses PrivacyPoolRelay for all three operations,
// regardless of which address actually submits the proof to PoolVault.
const baseFields = [
  { name: "data", type: "bytes" },
  { name: "asset", type: "address" },
  { name: "expiration", type: "uint256" },
] as const;
const sent = { name: "amountSent", type: "uint256" } as const;
const received = { name: "amountReceived", type: "uint256" } as const;
const types = {
  RelayTransferCommitment: [...baseFields, received],
  RelayWithdrawalCommitment: [...baseFields, sent, received],
  RelaySwapCommitment: [...baseFields, sent],
} as const;
type Spend = {
  token: keyof typeof tokens;
  value: bigint;
  balance: bigint;
  commitment: string;
};
const same = (a: string | undefined, b: string) =>
  a?.toLowerCase() === b.toLowerCase();

// A trusted deployment is supplied by the app, never by an invoice or quote.
export function createRelayGuard(trusted: RelayerInfo) {
  async function authenticate(
    primaryType: keyof typeof types,
    info: RelayerInfo,
    signed: FeeCommitment,
    amountSent: bigint,
    amountReceived: bigint,
  ) {
    const isSwap = primaryType === "RelaySwapCommitment";
    if (
      info.chainId !== 56 ||
      info.chainType !== "evm" ||
      info.status !== "active" ||
      info.url !== trusted.url ||
      !same(info.address, trusted.address) ||
      !same(
        info.processorAddress,
        isSwap ? relaySwapsAddress : trusted.processorAddress,
      )
    )
      throw Error(
        "Unexpected relayer, network or processor. Refresh the quote.",
      );

    const valid = await verifyTypedData({
      address: trusted.address,
      domain: {
        name: "Privacy Pools Relayer",
        version: "1",
        chainId: 56,
        verifyingContract: trusted.processorAddress,
      },
      types,
      primaryType,
      message: {
        data: signed.data,
        asset: signed.asset,
        expiration: BigInt(signed.expiration),
        amountSent,
        amountReceived,
      },
      signature: signed.signedRelayerCommitment,
    }).catch(() => false);
    if (!valid)
      throw Error(
        "Relayer signature did not match the quoted terms. Refresh the quote.",
      );
  }

  function checkInput(
    option: { tokenId: string; amount: string; inputCommitments: string[] },
    spend: Spend,
  ) {
    if (
      !same(option.tokenId, tokens[spend.token]) ||
      BigInt(option.amount) !== spend.value ||
      option.inputCommitments.length !== 1 ||
      !same(option.inputCommitments[0], spend.commitment)
    )
      throw Error("Unexpected input note, amount or asset. Refresh the quote.");
  }

  async function transfer(
    option: RelayTransferParams,
    spend: Spend,
    target: PaymentRequest | Address,
  ) {
    checkInput(option, spend);
    const {
      recipient,
      selectedQuote: { quote, relayerInfo },
    } = option;
    if (typeof target === "string") {
      if (
        !same(option.recipientEvmAddress, target) ||
        !recipient.publicViewingKey
      )
        throw Error("Unexpected transfer recipient or missing viewing key.");
    } else if (
      option.recipientEvmAddress !== undefined ||
      !same(target.tokenId, tokens[spend.token]) ||
      BigInt(target.amount) !== spend.value ||
      recipient.hint !== target.tag ||
      recipient.publicViewingKey !== target.paymentPubKey ||
      recipient.noteAddressHash.length !== target.noteAddressHashes.length ||
      !recipient.noteAddressHash.every(
        (hash, i) => hash === target.noteAddressHashes[i],
      )
    )
      throw Error("Transfer destination differs from the payment request.");
    const fee = verifyFee(quote, spend.balance, spend.value, spend.token);
    const c = quote.feeCommitment;
    // For transfers, amountReceived is the relay fee. The merchant's
    // amount and address are private and must not appear in this payload.
    await authenticate("RelayTransferCommitment", relayerInfo, c, 0n, fee);
    const [route] = decodeAbiParameters(PAYOUT_ROUTING_ABI, c.data);
    if (
      route.recipient === zeroAddress ||
      route.recipient !== route.feeRecipient ||
      route.feeAmount !== 0n ||
      route.nativeGas !== 0n
    )
      throw Error("Unexpected transfer fee routing. Refresh the quote.");
    return fee;
  }

  async function withdraw(
    option: {
      inputCommitments: string[];
      amount: string;
      tokenId: string;
      recipientAddress: Address;
      selectedQuote: {
        quote: WithdrawalRelayerQuote;
        relayerInfo: RelayerInfo;
      };
    },
    spend: Spend,
    recipient: Address,
  ) {
    checkInput(option, spend);
    const { quote, relayerInfo } = option.selectedQuote;
    const c = quote.feeCommitment;
    const fee = verifyFee(quote, spend.balance, spend.value, spend.token);
    const gross = spend.value + fee;
    await authenticate(
      "RelayWithdrawalCommitment",
      relayerInfo,
      c,
      gross,
      spend.value,
    );
    const [route] = decodeAbiParameters(PAYOUT_ROUTING_ABI, c.data);
    if (
      !same(option.recipientAddress, recipient) ||
      !same(c.recipient, recipient) ||
      !same(route.recipient, recipient) ||
      BigInt(c.amountSent) !== gross ||
      BigInt(quote.amountSent) !== gross ||
      BigInt(c.amountReceived) !== spend.value ||
      BigInt(quote.amountReceived) !== spend.value ||
      c.extraGas ||
      route.nativeGas !== 0n ||
      route.feeAmount !== fee ||
      (fee > 0n && route.feeRecipient === zeroAddress)
    )
      throw Error(
        "Unexpected withdrawal quote. Review the amount and recipient.",
      );
    return fee;
  }

  async function swap(q: PreparedSwapQuote, spend: Spend, recipient: Address) {
    const { quote, relayerInfo } = q.selectedQuote;
    const c = quote.feeCommitment;
    const net = BigInt(q.netAmount);
    const fee = verifyFee(quote, spend.balance, net, spend.token);
    await authenticate("RelaySwapCommitment", relayerInfo, c, spend.value, 0n);
    const [route] = decodeAbiParameters(RELAY_SWAP_ROUTING_ABI, c.data);
    const minimum = BigInt(q.minOutputAmount);
    if (
      spend.token !== "BNB" ||
      q.toChainId !== 56 ||
      !same(q.swapInputToken, native) ||
      net <= 0n ||
      net + fee !== spend.value ||
      BigInt(c.amountSent) !== spend.value ||
      fee !== BigInt(q.feeAmount) ||
      fee !== route.feeAmount ||
      (fee > 0n && route.feeRecipient === zeroAddress) ||
      minimum <= 0n ||
      minimum !== route.minOutputAmount ||
      minimum !== BigInt(q.destinationMinOutputAmount) ||
      minimum > BigInt(q.estimatedOutput) ||
      minimum < (BigInt(q.estimatedOutput) * 995n) / 1000n ||
      !same(c.recipient, recipient) ||
      !same(route.recipient, recipient) ||
      !same(route.fallbackAddress, recipient) ||
      !same(route.dustRecipient, recipient) ||
      !same(q.dustRecipient, recipient) ||
      !same(route.outputToken, usdt) ||
      !same(route.swapTarget, q.swapTarget) ||
      !same(route.approvalAddress, q.approvalAddress) ||
      route.swapTarget === zeroAddress ||
      route.swapCalldata === "0x" ||
      !same(route.swapCalldata, q.swapCalldata) ||
      route.nativeGas !== 0n ||
      route.swapValue !== 0n ||
      route.gasSwapMaxInput !== 0n ||
      route.gasSwapCalldata !== "0x" ||
      route.dustRescue.chainId !== 0n
    )
      throw Error(
        "Unexpected swap route, amount or recipient. Refresh the quote.",
      );
    return fee;
  }
  return { transfer, withdraw, swap };
}

export const relayGuard = createRelayGuard(relayer);
