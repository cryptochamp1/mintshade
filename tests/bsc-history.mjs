import { test } from "node:test";
import assert from "node:assert/strict";
import { toHex } from "viem";
import {
  deploymentBlock,
  maxHistoryRange,
  verifySnapshot,
  keystore,
} from "../src/bscHistory.ts";
import { vault } from "../src/checkChain.mjs";
const head = deploymentBlock + 22500000n;
function row(type, leaf = "1", n = 0) {
  return {
    eventType: type,
    blockNumber: String(head - 5n + BigInt(n)),
    leafIndex: "0",
    root: leaf,
    leaf,
  };
}
const sample = () => ({
  chainId: "56",
  hasMore: false,
  snapshotBlockNumber: String(head - 2n),
  leaves: [row("inserted")],
  keystoreLeaves: [row("leaf_inserted", "2"), row("leaf_updated", "3", 1)],
});
test("indexed public leaves warm both SDK caches through the snapshot block", async () => {
  const calls = [];
  const result = await verifySnapshot(sample(), head, async (address, root) => {
    calls.push([address, root]);
    return true;
  });
  assert.deepEqual(calls, [
    [vault, 1n],
    [keystore, 3n],
  ]);
  assert.deepEqual(result.stateLeafCacheSeed, {
    toBlock: head - 2n,
    leaves: [toHex(1n, { size: 32 })],
  });
  assert.deepEqual(result.keystoreLeafCacheSeed, {
    toBlock: head - 2n,
    leaves: [toHex(3n, { size: 32 })],
  });
});
test("reject incomplete, stale, forged or unrecognized trees before SDK use", async () => {
  for (const change of [
    { chainId: "1" },
    { hasMore: true },
    { snapshotBlockNumber: String(head + 2n) },
    { snapshotBlockNumber: String(head - maxHistoryRange) },
    { leaves: [] },
    { leaves: [{ ...row("inserted"), leafIndex: "1" }] },
    { leaves: [row("inserted"), row("inserted")] },
    { keystoreLeaves: [row("leaf_updated")] },
    { leaves: [{ ...row("inserted"), root: "7" }] },
    { leaves: [{ ...row("inserted"), blockNumber: String(head) }] },
    { leaves: [{ ...row("inserted"), leaf: "-1" }] },
  ])
    await assert.rejects(
      verifySnapshot({ ...sample(), ...change }, head, async () => true),
    );
  for (const denied of [vault, keystore])
    await assert.rejects(
      verifySnapshot(sample(), head, async (a) => a !== denied),
      /did not confirm/,
    );
});
