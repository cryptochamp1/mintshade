import { createPublicClient, http, parseAbi } from "viem";
import { bsc } from "viem/chains";
export const vault = "0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed";
/** Check only synthetic deposit proofs here. No signing or state changes. */
export async function checkChain({ pA, pB, pC, pubSignals }, rpc) {
  const client = createPublicClient({
    chain: bsc,
    transport: http(rpc || "https://bsc-rpc.publicnode.com", {
      retryCount: 1,
      timeout: 20000,
    }),
  });
  const chainId = await client.getChainId();
  if (chainId !== 56) throw Error("Expected BNB Smart Chain.");
  const blockNumber = await client.getBlockNumber();
  const address = await client.readContract({
    address: vault,
    abi: parseAbi(["function depositVerifier() view returns (address)"]),
    functionName: "depositVerifier",
    blockNumber,
  });
  const valid = await client.readContract({
    address,
    abi: parseAbi([
      "function verifyProof(uint256[2], uint256[2][2], uint256[2], uint256[4]) view returns (bool)",
    ]),
    functionName: "verifyProof",
    args: [pA, pB, pC, pubSignals],
    blockNumber,
    gas: 3000000n,
  });
  if (!valid) throw Error("The active BNB Chain verifier rejected the proof.");
  return {
    chainId,
    blockNumber: blockNumber.toString(),
    address,
    valid,
    method: "eth_call",
    transactionSent: false,
  };
}
