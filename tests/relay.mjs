import test from "node:test";
import assert from "node:assert/strict";
import { encodeAbiParameters, toHex, zeroAddress } from "viem";
import {
  PAYOUT_ROUTING_ABI,
  RELAY_SWAP_ROUTING_ABI,
  AddressSchema,
  RelayerInteractor,
} from "@0xbow/privacy-pools-v2-sdk";
import { native, share, units, usdt } from "../src/paymentTerms.ts";
import { relaySwapsAddress, relayGuard, relayer } from "../src/relay.ts";
import { fee, feeReceiver, signerFixture } from "./relay-fixture.mjs";

const recipient = "0x1111111111111111111111111111111111111111";
const commitment = toHex(8n, { size: 32 });
const spend = {
  token: "ppUSDT",
  value: units("39"),
  balance: units("50"),
  commitment,
};
const input = {
  inputCommitments: [commitment],
  tokenId: share,
  amount: toHex(spend.value),
};
const request = {
  tokenId: share,
  amount: input.amount,
  tag: toHex(2n, { size: 32 }),
  paymentPubKey: toHex(3n, { size: 32 }),
  noteAddressHashes: [toHex(4n, { size: 32 })],
};
const target = {
  noteAddressHash: request.noteAddressHashes,
  publicViewingKey: request.paymentPubKey,
  hint: request.tag,
};

test("transfer commits to the trusted signer and preserves all invoice slots", async () => {
  const { identity, transferQuote, guard } = signerFixture();
  const opt = {
    ...input,
    recipient: target,
    selectedQuote: { relayerInfo: identity, quote: await transferQuote() },
  };
  const check = (options = opt) => guard.transfer(options, spend, request);
  assert.equal(await check(), fee);
  for (const patch of [
    { chainId: 1 },
    { chainType: "stellar" },
    { url: "https://unexpected.invalid" },
    { status: "inactive" },
    { processorAddress: identity.address },
    { address: identity.processorAddress },
  ]) {
    const copy = structuredClone(opt);
    Object.assign(copy.selectedQuote.relayerInfo, patch);
    await assert.rejects(check(copy), /relayer, network or processor/);
  }
  const copy = structuredClone(opt);
  copy.selectedQuote.quote.feeCommitment.expiration++;
  await assert.rejects(check(copy), /signature/);
  copy.selectedQuote.quote.feeCommitment.expiration = Date.now();
  await assert.rejects(check(copy), /expired/);
  const wrongFee = structuredClone(opt);
  wrongFee.selectedQuote.quote.feeAmount =
    wrongFee.selectedQuote.quote.feeCommitment.feeAmount = (
      fee + 1n
    ).toString();
  await assert.rejects(check(wrongFee), /signature/);
  for (const patch of [
    { amount: "0x01" },
    { inputCommitments: [] },
    { tokenId: native },
    { recipient: { ...target, hint: target.publicViewingKey } },
    { recipient: { ...target, noteAddressHash: [] } },
    { recipient: { ...target, publicViewingKey: target.hint } },
    { recipientEvmAddress: recipient },
  ])
    await assert.rejects(check({ ...opt, ...patch }), /Unexpected|destination/);
  const send = { ...opt, recipientEvmAddress: recipient };
  assert.equal(await guard.transfer(send, spend, recipient), fee);
  await assert.rejects(guard.transfer(send, spend, feeReceiver), /recipient/);
  // The app trusts only its pinned production signer, never this synthetic signer.
  await assert.rejects(
    relayGuard.transfer(
      { ...opt, selectedQuote: { ...opt.selectedQuote, relayerInfo: relayer } },
      spend,
      request,
    ),
    /signature/,
  );
});

test("withdrawal checks both the signed payout bytes and gross and net amounts", async () => {
  const { sign, identity, guard } = signerFixture();
  const amountSent = (spend.value + fee).toString(),
    amountReceived = spend.value.toString();
  async function prepare(patch = {}) {
    const data = encodeAbiParameters(PAYOUT_ROUTING_ABI, [
      {
        recipient,
        feeRecipient: feeReceiver,
        feeAmount: fee,
        nativeGas: 0n,
        ...patch,
      },
    ]);
    const feeCommitment = await sign("RelayWithdrawalCommitment", {
      data,
      asset: share,
      expiration: Date.now() + 60_000,
      feeAmount: String(fee),
      amountSent,
      amountReceived,
      recipient,
      extraGas: false,
    });
    return {
      ...input,
      recipientAddress: recipient,
      selectedQuote: {
        relayerInfo: identity,
        quote: {
          feeCommitment,
          feeAmount: String(fee),
          amountSent,
          amountReceived,
        },
      },
    };
  }
  const check = (opt) => guard.withdraw(opt, spend, recipient);
  const valid = await prepare();
  assert.equal(await check(valid), fee);
  for (const patch of [
    { recipient: feeReceiver },
    { feeAmount: fee + 1n },
    { nativeGas: 1n },
    { feeRecipient: zeroAddress },
  ])
    await assert.rejects(check(await prepare(patch)), /withdrawal/);
  for (const patch of [{ amountSent: "1" }, { amountReceived: "1" }]) {
    const copy = structuredClone(valid);
    Object.assign(copy.selectedQuote.quote, patch);
    await assert.rejects(check(copy), /withdrawal/);
  }
  await assert.rejects(guard.withdraw(valid, spend, feeReceiver), /withdrawal/);
});

test("swap binds BNB input, same-chain USDT minimum, spender, calldata and recipient", async () => {
  const { sign, identity, guard } = signerFixture();
  const swapSpend = { ...spend, token: "BNB", value: units("1") };
  const swapTarget = "0x2222222222222222222222222222222222222222";
  const route = {
    swapTarget,
    approvalAddress: swapTarget,
    outputToken: usdt,
    recipient,
    feeRecipient: feeReceiver,
    fallbackAddress: recipient,
    dustRecipient: recipient,
    feeAmount: fee,
    minOutputAmount: units("600"),
    nativeGas: 0n,
    swapValue: 0n,
    gasSwapMaxInput: 0n,
    gasSwapCalldata: "0x",
    swapCalldata: "0x12345678",
    dustRescue: {
      chainId: 0n,
      tokenId: zeroAddress,
      isCanonical: false,
      spendingPubKey: "0x",
      viewingPubKey: "0x",
    },
  };
  async function prepare(patch = {}) {
    const data = encodeAbiParameters(RELAY_SWAP_ROUTING_ABI, [
      { ...route, ...patch },
    ]);
    const feeCommitment = await sign("RelaySwapCommitment", {
      data,
      asset: native,
      expiration: Date.now() + 60_000,
      feeAmount: String(fee),
      amountSent: String(swapSpend.value),
      recipient,
    });
    return {
      selectedQuote: {
        relayerInfo: { ...identity, processorAddress: relaySwapsAddress },
        quote: { feeCommitment, feeAmount: String(fee) },
      },
      netAmount: toHex(swapSpend.value - fee),
      swapInputToken: native,
      feeAmount: String(fee),
      minOutputAmount: toHex(route.minOutputAmount),
      destinationMinOutputAmount: toHex(route.minOutputAmount),
      estimatedOutput: String(units("601")),
      swapTarget,
      approvalAddress: swapTarget,
      swapCalldata: route.swapCalldata,
      dustRecipient: recipient,
      toChainId: 56,
    };
  }
  const check = (q) => guard.swap(q, swapSpend, recipient);
  const valid = await prepare();
  assert.equal(await check(valid), fee);
  for (const patch of [
    { swapTarget: recipient },
    { approvalAddress: recipient },
    { outputToken: share },
    { recipient: feeReceiver },
    { fallbackAddress: feeReceiver },
    { dustRecipient: feeReceiver },
    { feeAmount: 0n },
    { minOutputAmount: 0n },
    { swapValue: 1n },
    { nativeGas: 1n },
    { swapCalldata: "0xff" },
  ])
    await assert.rejects(check(await prepare(patch)), /swap route/);
  for (const patch of [
    { netAmount: "0x1" },
    { toChainId: 1 },
    { estimatedOutput: String(units("630")) },
  ])
    await assert.rejects(check({ ...valid, ...patch }), /swap route/);
});

if (process.env.CHECK_LIVE_QUOTES === "1") {
  test("read-only BNB transfer and withdrawal quotes match the pinned deployment and EIP-712 domain", async () => {
    const client = new RelayerInteractor({
      relayers: [relayer],
      addressSchema: AddressSchema,
      httpClient: {
        async post(url, body) {
          assert.ok(
            ["transfer", "receive"].some(
              (path) => url === relayer.url + "/v1/quote/evm/56/" + path,
            ),
          );
          const response = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(15000),
          });
          assert.ok(response.ok);
          const record = await response.json();
          assert.equal(
            record.processor,
            url.endsWith("transfer")
              ? relayer.address
              : relayer.processorAddress,
          );
          return record;
        },
      },
    });
    const quote = await client.getTransferQuote(relayer, {
      asset: share,
      commit: true,
      inputs: 1,
      outputs: 2,
    });
    assert.ok(
      (await relayGuard.transfer(
        {
          ...input,
          recipient: target,
          selectedQuote: { relayerInfo: relayer, quote },
        },
        spend,
        request,
      )) > 0n,
    );
    const amount = units("0.01");
    const withdrawal = await client.getWithdrawalQuote(relayer, {
      asset: native,
      recipient,
      amount: String(amount),
      commit: true,
      inputs: 1,
      outputs: 1,
      extraGas: false,
    });
    const withdrawalOption = {
      ...input,
      tokenId: native,
      amount: toHex(amount),
      recipientAddress: recipient,
      selectedQuote: { relayerInfo: relayer, quote: withdrawal },
    };
    assert.ok(
      (await relayGuard.withdraw(
        withdrawalOption,
        { ...spend, token: "BNB", value: amount },
        recipient,
      )) > 0n,
    );
  });
}
