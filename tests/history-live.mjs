// Read only. Disposable signer permits only local SDK key derivation.
import assert from "node:assert/strict";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { createPublicClient, parseAbi } from "viem";
import { bsc } from "viem/chains";
import {
  MerkleService,
  PoseidonHashService,
} from "@0xbow/privacy-pools-v2-sdk";
import { bscTransport } from "../src/bscRpc.mjs";
import { vault } from "../src/checkChain.mjs";
import { keystore, deploymentBlock } from "../src/bscHistory.ts";
import { unlock } from "../src/pool.ts";

const signer = privateKeyToAccount(generatePrivateKey());
const storage = new Map();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
    get length() {
      return storage.size;
    },
    key: (i) => Array.from(storage.keys())[i],
  },
});
const wallet = await unlock({
  request: async ({ method, params }) => {
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_requestAccounts" || method === "eth_accounts")
      return [signer.address];
    if (method === "eth_signTypedData_v4") {
      const data = JSON.parse(params[1]);
      assert.equal(data.primaryType, "SecretDerivation");
      return signer.signTypedData(data);
    }
    throw Error("Unexpected wallet operation");
  },
});
const reader = createPublicClient({ chain: bsc, transport: bscTransport() });
const tree = new MerkleService({
  hashService: await PoseidonHashService.create(),
});
const initial = wallet.session.exportStateLeafCache();
assert(
  initial && initial.toBlock > deploymentBlock,
  "Missing validated state seed",
);
assert(
  wallet.session.exportKeystoreLeafCache(),
  "Missing validated keystore seed",
);
for (let i = 0; i < 60; i++) {
  const state = wallet.session.exportStateLeafCache(),
    keys = wallet.session.exportKeystoreLeafCache();
  if (state.toBlock > initial.toBlock && keys.toBlock > initial.toBlock) break;
  await new Promise((r) => setTimeout(r, 250));
}
const head = await reader.getBlockNumber();
for (const [name, address, cache] of [
  ["pool", vault, wallet.session.exportStateLeafCache()],
  ["keystore", keystore, wallet.session.exportKeystoreLeafCache()],
]) {
  assert(
    cache.leaves.length > 0 &&
      cache.toBlock <= head &&
      head - cache.toBlock < 1000n,
  );
  const proof = await tree.generateMerkleProof(
    cache.leaves,
    cache.leaves.at(-1),
  );
  assert(
    await reader.readContract({
      address,
      abi: parseAbi(["function isKnownRoot(uint256) view returns (bool)"]),
      functionName: "isKnownRoot",
      args: [BigInt(proof.root)],
    }),
  );
  console.log(
    "PASS",
    name,
    cache.leaves.length,
    "indexed leaves, last block",
    cache.toBlock,
    "SDK membership proof against recognized BNB Chain root",
  );
}

for (const cap of [10150000000000000000n, 10200000000000000000n]) {
  const { shares, underlyingNeeded } = await wallet.quoteDeposit(cap);
  assert(
    shares >= 10n ** 19n && underlyingNeeded > 0n && underlyingNeeded <= cap,
  );
  console.log("PASS read-only USDT sizing under cap", cap, "shares", shares);
}
