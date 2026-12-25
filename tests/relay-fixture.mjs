// Only in-memory HTTP and RPC adapters. No endpoint here can submit a transaction.
import assert from "node:assert/strict";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { encodeAbiParameters, encodeEventTopics, parseAbi, toHex } from "viem";
import {
  AddressSchema,
  BN254_SCALAR_MODULUS,
  EvmContextHashService,
  PAYOUT_ROUTING_ABI,
  RelayerInteractor,
} from "@0xbow/privacy-pools-v2-sdk";
import { share, units } from "../src/paymentTerms.ts";
import { createRelayGuard, relayer } from "../src/relay.ts";

export const feeReceiver = "0x5555555555555555555555555555555555555555";
export const fee = units("0.025");
export const txHash = toHex(2n, { size: 32 });

// Model the official relayer's three different EIP-712 commitments.
export function signerFixture() {
  const signer = privateKeyToAccount(generatePrivateKey());
  const identity = {
    ...relayer,
    url: "https://offline.invalid",
    address: signer.address,
  };
  async function sign(primaryType, values) {
    const fields = [
      { name: "data", type: "bytes" },
      { name: "asset", type: "address" },
      { name: "expiration", type: "uint256" },
    ];
    const message = {
      data: values.data,
      asset: values.asset,
      expiration: BigInt(values.expiration),
    };
    if (primaryType !== "RelayTransferCommitment") {
      fields.push({ name: "amountSent", type: "uint256" });
      message.amountSent = BigInt(values.amountSent);
    }
    if (primaryType !== "RelaySwapCommitment") {
      fields.push({ name: "amountReceived", type: "uint256" });
      message.amountReceived = BigInt(
        values.amountReceived ?? values.feeAmount,
      );
    }
    const signedRelayerCommitment = await signer.signTypedData({
      domain: {
        name: "Privacy Pools Relayer",
        version: "1",
        chainId: 56,
        verifyingContract: identity.processorAddress,
      },
      primaryType,
      types: { [primaryType]: fields },
      message,
    });
    return { ...values, signedRelayerCommitment };
  }
  async function transferQuote() {
    const data = encodeAbiParameters(PAYOUT_ROUTING_ABI, [
      {
        recipient: feeReceiver,
        feeRecipient: feeReceiver,
        feeAmount: 0n,
        nativeGas: 0n,
      },
    ]);
    const feeCommitment = await sign("RelayTransferCommitment", {
      asset: share,
      expiration: Date.now() + 60_000,
      data,
      feeAmount: fee.toString(),
    });
    return {
      feeCommitment,
      feeAmount: fee.toString(),
      txCost: "1220000",
      gasPrice: "50000000",
      processor: identity.address,
    };
  }
  return { sign, identity, transferQuote, guard: createRelayGuard(identity) };
}

export function offlineRelay(contractAddress) {
  const { identity, guard, transferQuote } = signerFixture();
  let quote, payload;
  const relayerInteractor = new RelayerInteractor({
    addressSchema: AddressSchema,
    relayers: [identity],
    httpClient: {
      async post(url, body) {
        if (url === identity.url + "/v1/quote/evm/56/transfer") {
          assert.deepEqual(body, {
            asset: share,
            commit: true,
            inputs: 1,
            outputs: 2,
          });
          return (quote = await transferQuote());
        }
        assert.equal(url, identity.url + "/v1/relay/evm/56/transfer");
        assert.ok(quote);
        assert.equal(payload, undefined);
        assert.deepEqual(body.signedFeeCommitment, quote.feeCommitment);
        assert.equal(body.inputNullifierNumber, 1);
        assert.equal(body.outputCommitmentNumber, 2);
        assert.equal(body.noteData.length, 2);
        const signals = body.proof.publicSignals.map(BigInt);
        assert.equal(signals[6], fee);
        assert.equal(signals[7], BigInt(share));
        const context = new EvmContextHashService().computeTransactContext(
          { processor: quote.processor, data: quote.feeCommitment.data },
          body.noteData,
        );
        assert.equal(signals[8], BigInt(context) % BN254_SCALAR_MODULUS);
        payload = body;
        return { txHash };
      },
    },
  });
  const rpcInteractor = {
    async waitForTransactionReceipt(hash) {
      assert.equal(hash, txHash);
      const [nullifier, change, recipient] =
        payload.proof.publicSignals.map(BigInt);
      const topics = encodeEventTopics({
        abi: parseAbi([
          "event Transacted(uint256[] outputCommitments,uint256[] nullifierHashes,address indexed asset,uint256 withdrawnValue,address indexed caller)",
        ]),
        eventName: "Transacted",
        args: { asset: share, caller: identity.address },
      });
      const data = encodeAbiParameters(
        [{ type: "uint256[]" }, { type: "uint256[]" }, { type: "uint256" }],
        [[change, recipient], [nullifier], fee],
      );
      return {
        status: true,
        txHash,
        logs: [
          { address: contractAddress, topics, data, transactionHash: hash },
        ],
      };
    },
  };
  return { guard, relayerInteractor, rpcInteractor, submitted: () => payload };
}
