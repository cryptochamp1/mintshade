// These are public chain records. Never put wallet IDs, notes or credentials in
// the snapshot request. Keep the ASP association set separate from both trees.
import {
  MerkleService,
  PoseidonHashService,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  parseAbi,
  toHex,
  type Hex,
  type Address,
  type PublicClient,
} from "viem";
import { vault } from "./checkChain.mjs";

export const deploymentBlock = 119401440n;
export const aspUrl = "https://api-v2.0xbow.io";
export const entrypoint = "0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3";
export const keystore = "0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71";
export const maxHistoryRange = 50000n;
const roots = parseAbi(["function isKnownRoot(uint256) view returns (bool)"]);
type Seed = { leaves: Hex[]; toBlock: bigint };
type Snapshot = {
  chainId?: unknown;
  snapshotBlockNumber?: unknown;
  hasMore?: unknown;
  leaves?: unknown;
  keystoreLeaves?: unknown;
};
type RecordRow = {
  blockNumber?: unknown;
  leaf?: unknown;
  leafIndex?: unknown;
  eventType?: unknown;
  root?: unknown;
};
function integer(x: unknown) {
  if (
    typeof x !== "string" ||
    !/^(0|[1-9]\d{0,77})$/.test(x) ||
    BigInt(x) >= 2n ** 256n
  )
    throw Error("Invalid snapshot number.");
  return BigInt(x);
}
function readTree(input: unknown, toBlock: bigint, keys: boolean) {
  if (!Array.isArray(input) || !input.length)
    throw Error("Empty indexed tree.");
  const leaves: Hex[] = [];
  let last = deploymentBlock,
    root = 0n;
  for (const row of input as RecordRow[]) {
    const block = integer(row?.blockNumber);
    const index = integer(row.leafIndex);
    if (block < last || block > toBlock)
      throw Error("Inconsistent snapshot block.");
    if (row.eventType === (keys ? "leaf_inserted" : "inserted")) {
      if (index !== BigInt(leaves.length))
        throw Error("Missing or duplicate indexed leaf.");
    } else if (
      !keys ||
      row.eventType !== "leaf_updated" ||
      index >= BigInt(leaves.length)
    )
      throw Error("Unexpected leaf update.");
    // The SDK uses fixed-width hex when searching for the spend's leaf.
    leaves[Number(index)] = toHex(integer(row.leaf), { size: 32 });
    last = block;
    root = integer(row.root);
  }
  return { leaves, root };
}
export async function verifySnapshot(
  raw: unknown,
  head: bigint,
  known: (address: Address, root: bigint) => Promise<boolean>,
) {
  const snapshot = raw as Snapshot;
  if (snapshot?.chainId !== "56" || snapshot.hasMore !== false)
    throw Error("Incomplete or wrong-chain BNB snapshot.");
  const toBlock = integer(snapshot.snapshotBlockNumber);
  if (
    toBlock < deploymentBlock ||
    toBlock > head ||
    head - toBlock >= maxHistoryRange
  )
    throw Error("BNB snapshot outside the available range.");
  const state = readTree(snapshot.leaves, toBlock, false);
  const keys = readTree(snapshot.keystoreLeaves, toBlock, true);
  const tree = new MerkleService({
    hashService: await PoseidonHashService.create(),
  });
  async function validate(
    address: Address,
    { leaves, root }: typeof state,
  ): Promise<Seed> {
    if (
      !root ||
      BigInt(await tree.computeRoot(leaves)) !== root ||
      !(await known(address, root))
    )
      throw Error("BNB contract did not confirm the indexed tree.");
    return { toBlock, leaves };
  }
  const [stateLeafCacheSeed, keystoreLeafCacheSeed] = await Promise.all([
    validate(vault, state),
    validate(keystore, keys),
  ]);
  return { stateLeafCacheSeed, keystoreLeafCacheSeed };
}
export async function readBscHistory(
  reader: Pick<PublicClient, "getBlockNumber" | "getChainId" | "readContract">,
) {
  const response = await fetch(
    aspUrl + "/56/public/event-snapshot/payload?entrypoint=" + entrypoint,
    {
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(12500),
    },
  );
  if (!response.ok) throw Error("BNB snapshot temporarily unavailable.");
  const snapshot: unknown = await response.json();
  const [chain, head] = await Promise.all([
    reader.getChainId(),
    reader.getBlockNumber({ cacheTime: 0 }),
  ]);
  if (chain !== 56) throw Error("Expected BNB Smart Chain.");
  return verifySnapshot(snapshot, head, (address, root) =>
    reader.readContract({
      address,
      abi: roots,
      functionName: "isKnownRoot",
      args: [root],
    }),
  );
}
