import {
  createPublicClient,
  encodeAbiParameters,
  http,
  keccak256,
  parseAbi,
  toFunctionSelector,
  zeroAddress,
} from "viem";
import { bsc } from "viem/chains";
import { vault } from "./checkChain.mjs";

// Mirrors TransactVerifierRouter._computeKey and the official transact_1x2
// Groth16Verifier ABI. Read-only circuit interoperability check only. Synthetic
// roots cannot establish state membership or settlement on the deployed pool.
export async function checkTransfer({ pA, pB, pC, pubSignals }, rpc) {
  if (pubSignals.length !== 9)
    throw Error("Expected nine transact_1x2 public inputs.");
  const reader = createPublicClient({
    chain: bsc,
    transport: http(rpc || "https://bsc-rpc.publicnode.com", {
      retryCount: 1,
      timeout: 20000,
    }),
  });
  const chainId = await reader.getChainId();
  if (chainId !== 56) throw Error("Expected BNB Smart Chain.");
  const blockNumber = await reader.getBlockNumber();
  const key = keccak256(
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [1n, 2n]),
  );
  const { addr, selector } = await reader.readContract({
    address: vault,
    blockNumber,
    abi: parseAbi([
      "function verifiers(bytes32 key) view returns ((address addr,bytes4 selector))",
    ]),
    functionName: "verifiers",
    args: [key],
  });
  const abi = parseAbi([
    "function verifyProof(uint256[2],uint256[2][2],uint256[2],uint256[9]) view returns (bool)",
  ]);
  if (addr === zeroAddress || selector !== toFunctionSelector(abi[0]))
    throw Error(
      "PoolVault did not return the expected 1x2 verifier interface.",
    );
  const valid = await reader.readContract({
    address: addr,
    abi,
    functionName: "verifyProof",
    args: [pA, pB, pC, pubSignals],
    blockNumber,
    gas: 3000000n,
  });
  if (!valid)
    throw Error(
      "The active BNB Chain verifier rejected the sample transfer proof.",
    );
  return {
    chainId,
    blockNumber: blockNumber.toString(),
    circuit: "transact_1x2",
    address: addr,
    selector,
    valid,
    method: "eth_call",
    syntheticRoots: true,
    transactionSent: false,
  };
}
