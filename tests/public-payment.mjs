import test from "node:test";
import assert from "node:assert/strict";
import { keccak256, toHex, padHex, parseUnits } from "viem";
import { usdt } from "../src/paymentTerms.ts";
import { transferData, verifyPublic } from "../src/publicPayment.ts";

test("public transfers require the signed quote tag, token, recipient, amount and canonical receipt", async () => {
  const owner = "0x" + "11".repeat(20),
    from = "0x" + "22".repeat(20),
    hash = toHex(12n, { size: 32 }),
    blockHash = toHex(22n, { size: 32 });
  const link = { payTo: owner, price: "10.00", currentFragment: "one" };
  const metadata = { blockHash, blockNumber: 42n, from, to: usdt };
  const tx = {
    ...metadata,
    hash,
    chainId: 56,
    value: 0n,
    input: transferData(link),
  };
  const log = {
    address: usdt,
    transactionHash: hash,
    blockHash,
    topics: [
      keccak256(toHex("Transfer(address,address,uint256)")),
      padHex(from),
      padHex(owner),
    ],
    data: toHex(parseUnits("10", 18), { size: 32 }),
  };
  const receipt = {
    ...metadata,
    transactionHash: hash,
    status: "success",
    logs: [log],
  };
  const rpc = {
    getTransaction: async () => tx,
    getTransactionReceipt: async () => receipt,
    getBlock: async () => ({ hash: blockHash }),
    getBlockNumber: async () => 44n,
    getChainId: async () => 56,
  };
  const check = (l = {}, r = {}) =>
    verifyPublic({ ...link, ...l }, hash, owner, { ...rpc, ...r });
  await check();
  for (const l of [
    { price: "10.01" },
    { currentFragment: "two" },
    { payTo: from },
  ])
    await assert.rejects(check(l));
  for (const r of [
    { getBlockNumber: async () => 43n },
    { getChainId: async () => 1 },
    { getBlock: async () => ({ hash }) },
    { getTransaction: async () => ({ ...tx, to: owner }) },
  ])
    await assert.rejects(check({}, r));
  for (const change of [
    { status: "reverted" },
    { transactionHash: blockHash },
    { logs: [] },
    { logs: [log, log] },
    ...[
      { address: owner },
      { removed: true },
      { data: toHex(1n, { size: 32 }) },
      { topics: [log.topics[0], padHex(owner), padHex(from)] },
    ].map((fields) => ({ logs: [{ ...log, ...fields }] })),
  ])
    await assert.rejects(
      check(
        {},
        { getTransactionReceipt: async () => ({ ...receipt, ...change }) },
      ),
    );
});
