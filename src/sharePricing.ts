import { bscTransport } from "./bscRpc.mjs";
import {
  hasErrorAmounts,
  PP_ROUTER_ABI,
  PP_ROUTER_DEPOSIT_ABI,
  PP_YIELD_TOKEN_ABI,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  createPublicClient,
  decodeFunctionData,
  formatUnits,
  parseAbi,
  parseEventLogs,
  type Hex,
  type PublicClient,
  type Log,
} from "viem";
import { bsc } from "viem/chains";
import { vault } from "./checkChain.mjs";
import { invoiceShares, router, share, units, usdt } from "./paymentTerms.ts";

async function currentBnbBlock(rpcUrl: string) {
  const reader = createPublicClient({
    chain: bsc,
    transport: bscTransport(rpcUrl),
  });
  const [network, header] = await Promise.all([
    reader.getChainId(),
    reader.getBlock({ blockTag: "latest" }),
  ]);
  if (network !== bsc.id) throw Error("Expected a BNB Chain RPC.");
  const age = Date.now() - Number(header.timestamp) * 1000;
  if (!Number.isSafeInteger(age) || age > 600_000 || age < -60_000)
    throw Error(
      "Price data is stale. Refresh the quote with a synced BNB Chain RPC.",
    );
  return { reader, header };
}

// Both ppUSDT and BNB Chain USDT use 18 decimals. Quote the USDT value of
// shares, before redemption gas. A share is not a promise of a fixed dollar.
export async function priceAtBlock(usdtAmount: string, rpcUrl: string) {
  const price = units(usdtAmount);
  const now = Date.now();
  const { reader, header } = await currentBnbBlock(rpcUrl);
  const blockNumber = header.number;
  const validUntil = Math.min(now, Number(header.timestamp) * 1000) + 600_000;
  const shares = await invoiceShares(
    price,
    (assets) =>
      reader.readContract({
        address: share,
        abi: PP_YIELD_TOKEN_ABI,
        functionName: "previewDeposit",
        args: [assets],
        blockNumber,
      }),
    (amount) =>
      reader.readContract({
        address: router,
        abi: PP_ROUTER_ABI,
        functionName: "quoteWithdraw",
        args: [amount],
        blockNumber,
      }),
  );
  if (!Number.isSafeInteger(validUntil) || Date.now() >= validUntil)
    throw Error(
      "Price data is stale. Refresh the quote with a synced BNB Chain RPC.",
    );
  return {
    shares: formatUnits(shares, 18),
    block: blockNumber.toString(),
    validUntil,
  };
}

// Aave V3 reserve liquidityRate is a variable supply APR in ray units.
// Read the actual ppUSDT fee and verify the reserve's aToken is its backing
// asset. This is a spot estimate excluding transaction costs and incentives.
const aavePool = "0x6807dc923806fE8Fd134338EABCA509979a7e0cB";
const supplyAbi = parseAbi([
  "function feeBps() view returns (uint256)",
  "function asset() view returns (address)",
  // Only the fixed-width prefix through aTokenAddress is needed.
  "function getReserveData(address asset) view returns (uint256 configuration, uint128 liquidityIndex, uint128 currentLiquidityRate, uint128 variableBorrowIndex, uint128 currentVariableBorrowRate, uint128 currentStableBorrowRate, uint40 lastUpdateTimestamp, uint16 id, address aTokenAddress)",
]);

export async function shareMetricsAtBlock(rpcUrl: string) {
  const { reader, header } = await currentBnbBlock(rpcUrl);
  const blockNumber = header.number;
  async function estimateApy() {
    const [fee, backing, reserve] = await Promise.all([
      reader.readContract({
        address: share,
        abi: supplyAbi,
        functionName: "feeBps",
        blockNumber,
      }),
      reader.readContract({
        address: share,
        abi: supplyAbi,
        functionName: "asset",
        blockNumber,
      }),
      reader.readContract({
        address: aavePool,
        abi: supplyAbi,
        functionName: "getReserveData",
        args: [usdt],
        blockNumber,
      }),
    ]);
    if (fee > 10000n || backing !== reserve[8] || BigInt(backing) === 0n)
      return null;
    const netApr =
      Number(formatUnits(reserve[2], 27)) * (1 - Number(fee) / 10000);
    const seconds = 365 * 24 * 60 * 60;
    const apy = 100 * Math.expm1(seconds * Math.log1p(netApr / seconds));
    return Number.isFinite(apy) ? apy : null;
  }
  const [redemption, apyPercent] = await Promise.all([
    reader.readContract({
      address: router,
      abi: PP_ROUTER_ABI,
      functionName: "quoteWithdraw",
      args: [10n ** 18n],
      blockNumber,
    }),
    estimateApy().catch(() => null),
  ]);
  if (redemption <= 0n) throw Error("No ppUSDT redemption quote available.");
  return {
    usdtPerShare: formatUnits(redemption, 18),
    apyPercent,
    block: blockNumber.toString(),
    observedAt: Number(header.timestamp) * 1000,
  };
}

// The yield router forwards an exact-share deposit through the entrypoint.
// Check the proof's public amount, asset and commitment against the note the
// SDK will save, and the on-chain cap against what the wallet owner reviewed.
type YieldDeposit = {
  depositTx: { to: string; data: Hex; value: string };
  pendingNote: {
    commitment: string;
    value: string;
    tokenId: string;
    isOwned: boolean;
  };
  sharesValue: bigint;
  maxUnderlyingIn: bigint;
  underlyingNeeded: bigint;
};
export function validateYieldDeposit(plan: YieldDeposit, budget: bigint) {
  const { depositTx: tx, pendingNote: note } = plan;
  const {
    args: [proof, , , cap],
  } = decodeFunctionData({ abi: PP_ROUTER_DEPOSIT_ABI, data: tx.data });
  const [commitment, asset, amount] = proof.pubSignals;
  if (
    tx.to.toLowerCase() !== router.toLowerCase() ||
    BigInt(tx.value) !== 0n ||
    !note.isOwned ||
    note.tokenId.toLowerCase() !== share.toLowerCase() ||
    asset !== BigInt(share) ||
    commitment !== BigInt(note.commitment) ||
    amount <= 0n ||
    amount !== BigInt(note.value) ||
    amount !== plan.sharesValue ||
    cap !== plan.maxUnderlyingIn ||
    cap > budget ||
    plan.underlyingNeeded <= 0n ||
    plan.underlyingNeeded > cap
  )
    throw Error("Unexpected yield route, share amount or USDT spending cap.");
}

export function verifyYieldReceipt(
  logs: Log[],
  plan: Pick<YieldDeposit, "pendingNote" | "sharesValue">,
) {
  const events = parseEventLogs({
    abi: parseAbi([
      "event Deposited(uint256 outputCommitment,address indexed asset,uint256 depositedValue,address indexed caller)",
    ]),
    logs: logs.filter(
      (log) => log.address.toLowerCase() === vault.toLowerCase(),
    ),
  });
  if (
    !events.some(
      ({ args }) =>
        args.outputCommitment === BigInt(plan.pendingNote.commitment) &&
        args.asset.toLowerCase() === share.toLowerCase() &&
        args.depositedValue === plan.sharesValue,
    )
  )
    throw Error(
      "Receipt did not confirm the expected ppUSDT deposit. Inspect your wallet history and sync before retrying.",
    );
}

// The SDK previews capacity and quotes the router on separate reads. If the
// rate moves by a few wei, re-size slightly below the cap once. Never increase
// the user's approval or retry an approval, deposit or signature.
export async function sizeDeposit(
  budget: bigint,
  size: (
    amount: bigint,
  ) => Promise<{ shares: bigint; underlyingNeeded: bigint }>,
) {
  let result;
  try {
    result = await size(budget);
  } catch (error) {
    if (!hasErrorAmounts(error)) throw error;
    const { code, side, values } = error.amounts;
    const { quote, budget: spendable } = values;
    if (
      code !== "invalidYieldAmount" ||
      side !== "spent" ||
      typeof quote !== "bigint" ||
      typeof spendable !== "bigint" ||
      spendable <= 0n ||
      spendable > budget ||
      quote <= spendable ||
      (quote - spendable) * 1000000n > budget
    )
      throw error;
    const margin = (budget + 999999n) / 1000000n;
    result = await size(spendable - margin);
  }
  if (
    result.shares <= 0n ||
    result.underlyingNeeded <= 0n ||
    result.underlyingNeeded > budget
  )
    throw Error("Deposit quote exceeds your budget. Refresh the rate.");
  return result;
}

// The SDK reads previewDeposit and router.quote separately. Keep those reads
// on one block per sizing attempt. No pin survives into proof preparation,
// approval planning or the final router quote. Each wallet owns its scope.
export function depositQuotes(
  reader: Pick<PublicClient, "readContract" | "getBlockNumber">,
) {
  let block: bigint | undefined;
  let sizing = false;
  return {
    readContract(params: Parameters<PublicClient["readContract"]>[0]) {
      const address = params.address?.toLowerCase();
      const pricing =
        (address === share.toLowerCase() &&
          params.functionName === "previewDeposit") ||
        (address === router.toLowerCase() && params.functionName === "quote");
      return reader.readContract(
        pricing && block !== undefined
          ? { ...params, blockNumber: block }
          : params,
      );
    },
    async size(budget: bigint, size: Parameters<typeof sizeDeposit>[1]) {
      if (sizing) throw Error("A deposit quote is already in progress.");
      sizing = true;
      try {
        return await sizeDeposit(budget, async (amount) => {
          block = await reader.getBlockNumber({ cacheTime: 0 });
          try {
            return await size(amount);
          } finally {
            block = undefined;
          }
        });
      } finally {
        sizing = false;
      }
    },
  };
}
