import {
  earnPosition,
  enteredAmount,
  estimate,
  display,
} from "../src/earnPosition.ts";

import test from "node:test";
import assert from "node:assert/strict";
import {
  CryptoService,
  NoteDiscoveryService,
  decodeNoteData,
  PaymentRequestService,
  PoseidonHashService,
  NoteComputationService,
  parsePaymentRequest,
  PP_YIELD_TOKEN_ABI,
  PP_ROUTER_ABI,
} from "@0xbow/privacy-pools-v2-sdk";
import { decodeFunctionData, toHex } from "viem";
import {
  encodeRequest,
  decodeRequest,
  requestDeadline,
  assertRequestLive,
  invoiceShares,
  router,
  share,
  native,
  units,
  verifyFee,
  selectNote,
  confirmedHash,
} from "../src/paymentTerms.ts";
import { priceAtBlock } from "../src/sharePricing.ts";

test("SDK requests keep the deadline without exposing recovery data", async () => {
  const cryptoService = new CryptoService();
  const hashService = await PoseidonHashService.create();
  const keys = cryptoService.generateEphemeralKeyPair();
  const noteComputationService = new NoteComputationService({
    hashService,
    cryptoService,
  });
  const service = new PaymentRequestService({
    ownerAddress: "0x1111111111111111111111111111111111111111",
    cryptoService,
    hashService,
    noteComputationService,
    keystoreManager: { getViewingKeyPair: () => keys },
    storageAdapter: { saveState: async () => {} },
  });
  for (const tokenId of [share, native]) {
    const record = await service.generate({
      tokenId,
      amount: toHex(units("15.5")),
    });
    const raw = encodeRequest(record);
    const req = decodeRequest(raw);
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString());
    assert.deepEqual(parsed, parsePaymentRequest(JSON.stringify(parsed)));
    assert.deepEqual(parsed, req);
    assert.equal(req.noteAddressHashes.length, 5);
    assert.equal(req.expiresAt, record.expiresAt);
    assert.ok(requestDeadline(req) > Date.now());
    // Simulate a chain event using the SDK's actual blind-note encoding. A tag
    // match without a usable secret in the merchant's request is insufficient.
    const receipt = noteComputationService.generatePaymentRequestNoteData(
      {
        noteAddressHash: req.noteAddressHashes[0],
        label: cryptoService.generateSecret(),
        tokenId,
        value: toHex(BigInt(req.amount), { size: 32 }),
      },
      req.paymentPubKey,
      req.tag,
    );
    const event = {
      ...decodeNoteData(receipt.data),
      hint: receipt.hint,
      txHash: toHex(1n, { size: 32 }),
      blockNumber: "0x01",
    };
    const scanner = new NoteDiscoveryService({
      cryptoService,
      hashService,
      noteComputationService,
    });
    assert.deepEqual(scanner.scanPaymentRequests([event], [req]), []);
    const found = scanner.scanPaymentRequests(
      [event],
      await service.getScannableRequests(),
    );
    assert.equal(found.length, 1);
    assert.equal(found[0].paymentId, req.paymentId);
    assert.equal(
      found[0].noteSecret,
      record.noteSecretsMap.get(req.noteAddressHashes[0]),
    );
    assert.equal(found[0].tokenId.toLowerCase(), req.tokenId.toLowerCase());
    assert.equal(BigInt(found[0].value), BigInt(req.amount));
    await service.markFulfilled(req.paymentId, {
      commitment: found[0].commitment,
      noteAddressHash: req.noteAddressHashes[0],
      value: found[0].value,
    });
    assert.equal(record.status, "FULFILLED");
    const encode = (body) =>
      Buffer.from(JSON.stringify(body)).toString("base64url");
    const expired = { ...req, expiresAt: toHex(Date.now()) };
    assert.throws(() => encodeRequest(expired), /expired/);
    assert.throws(() => decodeRequest(encode(expired)), /expired/);
    assert.throws(
      () => assertRequestLive(decodeRequest(encode(expired), true)),
      /expired/,
    );
    for (const patch of [
      { expiresAt: undefined },
      { expiresAt: 1 },
      { expiresAt: "0xfffxyz" },
      { expiresAt: "0x0" },
      { expiresAt: toHex(2n ** 53n) },
      { amount: "0x0" },
      { paymentPubKey: "0x1" },
      { noteAddressHashes: [req.tag, req.tag] },
      { tokenId: router },
    ])
      assert.throws(() => decodeRequest(encode({ ...req, ...patch }), true));
  }
});

test("balances, relay commitment and receipt checks fail closed", () => {
  const note = {
    isOwned: true,
    status: "ACTIVE",
    tokenId: share,
    value: toHex(units("30")),
  };
  const large = { ...note, value: toHex(units("50")) };
  const notes = [
    note,
    note,
    { ...large, status: "PENDING" },
    { ...large, isOwned: false },
    { ...large, tokenId: native },
  ];
  assert.throws(() => selectNote(notes, "ppUSDT", units("40")), /split/);
  assert.throws(() => selectNote(notes, "ppUSDT", units("61")), /Insufficient/);
  assert.equal(selectNote([...notes, large], "ppUSDT", units("40")), large);
  const signed = {
    asset: share,
    feeAmount: toHex(units("0.25")),
    expiration: Date.now() + 120000,
  };
  const quote = { feeAmount: signed.feeAmount, feeCommitment: signed };
  const verify = (q, value = "29.75") =>
    verifyFee(q, units("30"), units(value), "ppUSDT");
  assert.equal(verify(quote), units("0.25"));
  assert.throws(() => verify(quote, "30"), /including the relay fee/);
  assert.throws(() => verify({ ...quote, feeAmount: "0x1" }), /Unexpected/);
  assert.throws(
    () => verify({ ...quote, feeCommitment: { ...signed, asset: native } }),
    /Unexpected/,
  );
  assert.throws(
    () =>
      verify({
        ...quote,
        feeCommitment: { ...signed, expiration: Date.now() },
      }),
    /expired/,
  );
  assert.throws(
    () => confirmedHash({ status: false, txHash: "0x123" }),
    /reverted/,
  );
});

test("share quote uses whole wei and a reverse check", async () => {
  for (const invalid of ["0", "-1", "1e2", "1.0000000000000000001"])
    assert.throws(() => units(invalid));
  const preview = async (value) => (value * 1000n) / 1041n;
  const withdraw = async (value) => (value * 1041n) / 1000n;
  const price = units("19.93");
  const shares = await invoiceShares(price, preview, withdraw);
  assert.ok((await withdraw(shares)) >= price);
  assert.ok(shares < price);
  await assert.rejects(
    invoiceShares(price, preview, async () => 0n),
    /Unable/,
  );
});

test("invoice quote pins both contracts to one BNB block and rejects stale data", async (t) => {
  const calls = [];
  const now = Date.now();
  let timestamp = Math.floor(now / 1000),
    chain = 56;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const { id, method, params } = JSON.parse(opts.body);
    let result;
    if (method === "eth_chainId") result = toHex(chain);
    else if (method === "eth_getBlockByNumber")
      result = {
        number: "0x34",
        timestamp: toHex(timestamp),
        transactions: [],
      };
    else {
      assert.equal(method, "eth_call");
      assert.equal(params[1], "0x34");
      const { data, to } = params[0];
      const { functionName, args } = decodeFunctionData({
        abi: [...PP_YIELD_TOKEN_ABI, ...PP_ROUTER_ABI],
        data,
      });
      calls.push([functionName, to.toLowerCase()]);
      result = toHex(
        functionName === "previewDeposit"
          ? (args[0] * 4n) / 5n
          : (args[0] * 5n) / 4n,
        { size: 32 },
      );
    }
    return Response.json({ id, jsonrpc: "2.0", result });
  });
  const quote = () => priceAtBlock("25", "https://rpc.invalid");
  const priced = await quote();
  assert.deepEqual(priced, {
    block: "52",
    shares: "20",
    validUntil: timestamp * 1000 + 600000,
  });
  assert.ok(priced.validUntil <= now + 600000);
  assert.deepEqual(calls, [
    ["previewDeposit", share.toLowerCase()],
    ["quoteWithdraw", router.toLowerCase()],
  ]);
  timestamp -= 610;
  await assert.rejects(quote(), /stale/);
  chain = 1;
  await assert.rejects(quote(), /BNB Chain/);
});

test("SDK redemption encodes a public router payment with the specified USDT slippage floor", async () => {
  const {
    EvmPoolSessionYieldWithdraw,
    PP_ROUTER_WITHDRAW_ABI,
    PAYOUT_ROUTING_ABI,
  } = await import("@0xbow/privacy-pools-v2-sdk");
  const { decodeAbiParameters, encodeFunctionData } = await import("viem");
  const { usdt } = await import("../src/paymentTerms.ts");
  const recipient = "0x1111111111111111111111111111111111111111";
  const amount = units("18");
  const underlying = units("19");
  // Stub the external chain and prover only. Exercise the SDK's actual EVM
  // withdrawal adapter and decode its output before any signing step.
  const withdraw = new EvmPoolSessionYieldWithdraw({
    deployment: {
      ppRouter: router,
      ppUSDC: share,
      underlying: usdt,
      underlyingDecimals: 18,
      ppUSDCDecimals: 18,
    },
    router: {
      quoteWithdraw: async (n) => {
        assert.equal(n, amount);
        return underlying;
      },
    },
    orchestrator: {
      prepareTransact: async (params) => {
        assert.equal(params.tokenId, share);
        assert.equal(params.processorAddress, router);
        assert.equal(BigInt(params.amountOut), amount);
        const proof = {
          pA: [0n, 0n],
          pB: [
            [0n, 0n],
            [0n, 0n],
          ],
          pC: [0n, 0n],
          pubSignals: [
            [1n],
            [2n],
            [3n],
            [4n],
            [5n],
            [amount],
            [BigInt(share)],
            [6n],
          ],
        };
        const data = encodeFunctionData({
          abi: [
            {
              type: "function",
              name: "transact",
              stateMutability: "nonpayable",
              inputs: PP_ROUTER_WITHDRAW_ABI[0].inputs.slice(0, 3),
              outputs: [],
            },
          ],
          functionName: "transact",
          args: [proof, params.transactParams, []],
        });
        return { transactTx: { data }, spentNotes: [], changePendingNotes: [] };
      },
    },
  });
  const plan = await withdraw.prepareYieldWithdraw({
    inputCommitments: [toHex(1n, { size: 32 })],
    amount,
    amountOut: amount,
    recipient,
    slippageBps: 50n,
  });
  const {
    args: [proof, processor, , floor],
  } = decodeFunctionData({
    abi: PP_ROUTER_WITHDRAW_ABI,
    data: plan.withdrawTx.data,
  });
  assert.equal(plan.withdrawTx.to, router);
  assert.equal(BigInt(plan.withdrawTx.value), 0n);
  assert.equal(processor.processor, router);
  assert.equal(proof.pubSignals[5][0], amount);
  const [route] = decodeAbiParameters(PAYOUT_ROUTING_ABI, processor.data);
  assert.equal(route.recipient, recipient);
  assert.equal(route.feeAmount, 0n);
  assert.equal(route.nativeGas, 0n);
  assert.equal(floor, (underlying * 995n) / 1000n);
});

test("share metrics use the actual redemption quote and annualize the net Aave supply rate", async (t) => {
  const { shareMetricsAtBlock } = await import("../src/sharePricing.ts");
  const { toFunctionSelector, encodeAbiParameters } = await import("viem");
  const now = Math.floor(Date.now() / 1000);
  const backing = "0x1111111111111111111111111111111111111111";
  let reserveToken = backing;
  t.mock.method(globalThis, "fetch", async (_url, options) => {
    const { id, method, params } = JSON.parse(options.body);
    let result;
    if (method === "eth_chainId") result = "0x38";
    else if (method === "eth_getBlockByNumber")
      result = { number: "0x1234", timestamp: toHex(now), transactions: [] };
    else {
      assert.equal(method, "eth_call");
      assert.equal(params[1], "0x1234");
      const selector = params[0].data.slice(0, 10);
      if (selector === toFunctionSelector("getReserveData(address)")) {
        result = encodeAbiParameters(
          [...Array(8).fill({ type: "uint256" }), { type: "address" }],
          [0n, 0n, 10n ** 26n, 0n, 0n, 0n, 0n, 0n, reserveToken],
        );
      } else if (selector === toFunctionSelector("asset()"))
        result = toHex(BigInt(backing), { size: 32 });
      else if (selector === toFunctionSelector("feeBps()"))
        result = toHex(2000n, { size: 32 });
      else {
        assert.equal(selector, toFunctionSelector("quoteWithdraw(uint256)"));
        assert.equal(params[0].to.toLowerCase(), router.toLowerCase());
        result = toHex(units("1.0638"), { size: 32 });
      }
    }
    return Response.json({ id, jsonrpc: "2.0", result });
  });
  const read = () => shareMetricsAtBlock("https://rpc.invalid");
  const first = await read();
  assert.equal(first.usdtPerShare, "1.0638");
  assert.equal(first.observedAt, now * 1000);
  assert.equal(first.block, "4660");
  assert.ok(Math.abs(first.apyPercent - Math.expm1(0.08) * 100) < 1e-6);
  reserveToken = share;
  assert.deepEqual(await read(), { ...first, apyPercent: null });
});

test("yield deposit validates the actual cap and persists only its own PoolVault event", async () => {
  const { validateYieldDeposit, verifyYieldReceipt } =
    await import("../src/sharePricing.ts");
  const { PP_ROUTER_DEPOSIT_ABI } = await import("@0xbow/privacy-pools-v2-sdk");
  const {
    encodeAbiParameters,
    encodeEventTopics,
    encodeFunctionData,
    parseAbi,
  } = await import("viem");
  const { vault } = await import("../src/checkChain.mjs");
  const cap = units("42"),
    amount = units("40");
  const pendingNote = {
    commitment: "0x1234",
    value: toHex(amount),
    tokenId: share,
    isOwned: true,
  };
  function plan(limit = cap) {
    const data = encodeFunctionData({
      abi: PP_ROUTER_DEPOSIT_ABI,
      functionName: "depositExactShares",
      args: [
        {
          pA: [0n, 0n],
          pB: [
            [0n, 0n],
            [0n, 0n],
          ],
          pC: [0n, 0n],
          pubSignals: [0x1234n, BigInt(share), amount, 0n],
        },
        { hint: toHex(3n, { size: 32 }), data: "0x" },
        "0x",
        limit,
      ],
    });
    return {
      depositTx: { to: router, data, value: "0x0" },
      pendingNote,
      sharesValue: amount,
      maxUnderlyingIn: cap,
      underlyingNeeded: amount,
    };
  }
  validateYieldDeposit(plan(), cap);
  assert.throws(() => validateYieldDeposit(plan(cap + 1n), cap), /cap/);
  assert.throws(
    () => validateYieldDeposit({ ...plan(), sharesValue: amount + 1n }, cap),
    /share/,
  );
  const topics = encodeEventTopics({
    abi: parseAbi([
      "event Deposited(uint256 outputCommitment,address indexed asset,uint256 depositedValue,address indexed caller)",
    ]),
    eventName: "Deposited",
    args: { asset: share, caller: router },
  });
  const data = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }],
    [0x1234n, amount],
  );
  const log = { address: vault, topics, data };
  verifyYieldReceipt([log], plan());
  assert.throws(
    () => verifyYieldReceipt([{ ...log, address: router }], plan()),
    /did not confirm/,
  );
  assert.throws(
    () =>
      verifyYieldReceipt([log], {
        ...plan(),
        pendingNote: { ...pendingNote, commitment: "0x1235" },
      }),
    /did not confirm/,
  );
});

test("Earn separates active shares, single redemption limit and pending shares", () => {
  const item = (
    amount,
    status = "ACTIVE",
    tokenId = share,
    isOwned = true,
  ) => ({ status, tokenId, isOwned, value: toHex(units(amount)) });
  const notes = [
    item("60"),
    item("40"),
    item("8", "INACTIVE"),
    item("1", "PENDING"),
    item("50", "SPENT"),
    item("68", "ACTIVE", native),
    item("67", "ACTIVE", share, false),
    item("100", "EXITED"),
  ];
  assert.deepEqual(earnPosition(notes), {
    active: units("100"),
    pending: units("9"),
    largest: units("60"),
  });
  assert.equal(selectNote(notes, "ppUSDT", units("60")).value, notes[0].value);
  assert.throws(
    () => selectNote(notes, "ppUSDT", units("61")),
    /split across notes/,
  );
});

test("Earn previews use fixed-point values and reject invalid inputs and missing rates", () => {
  const rate = units("1.006");
  assert.equal(estimate(units("50"), rate, true), units("50.3"));
  assert.equal(estimate(units("50.3"), rate, false), units("50"));
  assert.equal(estimate(1n, 0n, true), undefined);
  assert.equal(display(1n), "<0.0001");
  assert.equal(
    display(units("100000000000000000000.0289"), 2, 2),
    "100,000,000,000,000,000,000.02",
  );
  for (const value of [
    "",
    "-1",
    "0",
    "1e10",
    "1.0000000000000000001",
    "Infinity",
  ])
    assert.equal(enteredAmount(value), 0n);
});

test("a small router rate drift re-sizes once below the original USDT cap", async () => {
  const { sizeDeposit } = await import("../src/sharePricing.ts");
  const { InvalidYieldAmount } = await import("@0xbow/privacy-pools-v2-sdk");
  const full = 10200000000000000000n;
  const spendable = 10199989800000000000n;
  const drift = new InvalidYieldAmount("changed", {
    side: "spent",
    code: "invalidYieldAmount",
    values: { quote: 10199989803977529140n, budget: spendable },
  });
  const budgets = [];
  const result = await sizeDeposit(full, async (amount) => {
    budgets.push(amount);
    if (amount === full) throw drift;
    return { shares: 10n ** 19n, underlyingNeeded: amount };
  });
  assert.equal(budgets.length, 2);
  assert(
    result.underlyingNeeded < spendable &&
      result.underlyingNeeded > 10199970000000000000n,
  );
  let attempts = 0;
  await assert.rejects(
    sizeDeposit(full, async () => {
      attempts++;
      throw drift;
    }),
  );
  assert.equal(attempts, 2);
  await assert.rejects(
    sizeDeposit(full, async () => ({
      shares: 1n,
      underlyingNeeded: full + 1n,
    })),
    /exceeds/,
  );
  await assert.rejects(
    sizeDeposit(full, async () => {
      throw Error("network");
    }),
    /network/,
  );
});

test("deposit sizing pins only the two SDK pricing reads and releases each attempt", async () => {
  const { depositQuotes } = await import("../src/sharePricing.ts");
  const { InvalidYieldAmount } = await import("@0xbow/privacy-pools-v2-sdk");
  let head = 100n;
  const seen = [];
  const scope = depositQuotes({
    getBlockNumber: async () => ++head,
    readContract: async ({ blockNumber }) => {
      seen.push(blockNumber);
    },
  });
  const preview = { address: share, functionName: "previewDeposit" };
  const quote = { address: router, functionName: "quote" };
  const full = 10200000000000000000n;
  const spendable = 10199989800000000000n;
  await scope.size(full, async (cap) => {
    await scope.readContract(preview);
    await scope.readContract({ ...quote, functionName: "quoteWithdraw" });
    await scope.readContract(quote);
    if (cap === full)
      throw new InvalidYieldAmount("rate tick", {
        side: "spent",
        code: "invalidYieldAmount",
        values: { quote: spendable + 3900000000n, budget: spendable },
      });
    return { shares: 10n ** 19n, underlyingNeeded: cap };
  });
  await scope.readContract(quote);
  await assert.rejects(
    scope.size(full, async () => {
      throw Error("provider unavailable");
    }),
  );
  await scope.readContract(preview);
  assert.deepEqual(seen, [
    101n,
    undefined,
    101n,
    102n,
    undefined,
    102n,
    undefined,
    undefined,
  ]);
});
