import {
  aspUrl,
  entrypoint,
  keystore,
  deploymentBlock,
  maxHistoryRange,
  readBscHistory,
} from "./bscHistory.ts";
import { bscTransport, defaultRpc, logPage } from "./bscRpc.mjs";
import {
  checkSigner,
  migrateWalletStorage,
  sdkRecord,
} from "./walletStorage.ts";
import { checkChain, vault } from "./checkChain.mjs";
import {
  APP_IDENTIFIER,
  LiFiSwapQuoteProvider,
  PP_ROUTER_WITHDRAW_ABI,
  PAYOUT_ROUTING_ABI,
  EvmPoolSession,
  CryptoService,
  LocalStorageService,
  ViemRPCInteractor,
  PoolSessionBuilder,
  type PaymentRequest,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  createPublicClient,
  decodeFunctionData,
  decodeAbiParameters,
  parseEventLogs,
  parseAbi,
  erc20Abi,
  toHex,
  keccak256,
  toBytes,
  createWalletClient,
  custom,
  parseUnits,
  formatUnits,
  isAddress,
  recoverTypedDataAddress,
  type Address,
  type EIP1193Provider,
  zeroAddress,
} from "viem";
import { bsc } from "viem/chains";

import {
  assertRequestLive,
  confirmedHash,
  native,
  router,
  selectNote,
  share,
  tokens,
  units,
  usdt,
} from "./paymentTerms.ts";
import {
  priceAtBlock,
  shareMetricsAtBlock,
  validateYieldDeposit,
  depositQuotes,
  verifyYieldReceipt,
} from "./sharePricing.ts";
import { relayer, relayGuard, relaySwapsAddress } from "./relay.ts";
export {
  decodeRequest,
  encodeRequest,
  native,
  requestDeadline,
  share,
  tokens,
  usdt,
} from "./paymentTerms.ts";
const rpcUrl = import.meta.env?.VITE_BSC_RPC || defaultRpc;

// The SDK can request a full chain replay when the index is unavailable.
// Don't start tens of thousands of calls to a public node or truncate history.
class WalletReads extends ViemRPCInteractor {
  override async getLogsPaginated(
    params: Parameters<ViemRPCInteractor["getLogsPaginated"]>[0],
  ) {
    if (rpcUrl === defaultRpc) {
      const end = params.toBlock ?? BigInt(await this.getBlockNumber());
      if (end - (params.fromBlock ?? deploymentBlock) >= maxHistoryRange) {
        throw Error(
          "BNB history is outside the recent range. Reconnect to refresh the verified index.",
        );
      }
      return super.getLogsPaginated({ ...params, toBlock: end });
    }
    return super.getLogsPaginated(params);
  }
}
export async function quoteInvoice(usdt: string) {
  return priceAtBlock(usdt, rpcUrl);
}

const deployment = {
  poolAddress: vault as Address,
  entrypointAddress: entrypoint,
  keystoreAddress: keystore,
  aspRegistryAddress: "0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0",
  relaySwapsAddress,
} as const;

export function readShareMetrics() {
  return shareMetricsAtBlock(rpcUrl);
}

async function artifact(name: string, path: string) {
  if (!/^(deposit|transact_1x[123])$/.test(name))
    throw Error("This build supports one input note per transaction.");
  const r = await fetch("./circuits/" + name + "/" + path);
  if (!r.ok || r.headers.get("Content-Type")?.includes("text/html"))
    throw Error("Missing proof files. Run the circuit setup and rebuild.");
  return new Uint8Array(await r.arrayBuffer());
}
export const circuits = {
  getWasm: (n: string) => artifact(n, n + "_js/" + n + ".wasm"),
  getProvingKey: (n: string) => artifact(n, "groth16_pkey.zkey"),
  getVerificationKey: (n: string) => artifact(n, "groth16_vkey.json"),
};
// Privacy Pools v2 standardized secret derivation. Changing any field changes recovery.
export async function unlock(provider: EIP1193Provider) {
  const [ownerAddress] = await provider.request({
    method: "eth_requestAccounts",
  });
  if (!ownerAddress) throw Error("No wallet account available.");
  if (Number(await provider.request({ method: "eth_chainId" })) !== 56)
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x38" }],
    });
  async function check() {
    const [a] = await provider.request({ method: "eth_accounts" });
    if (
      a?.toLowerCase() !== ownerAddress.toLowerCase() ||
      Number(await provider.request({ method: "eth_chainId" })) !== 56
    )
      throw Error("Wallet or network changed. Reconnect to BNB Chain.");
  }
  await check();
  const wallet = createWalletClient({
    account: ownerAddress,
    chain: bsc,
    transport: custom(provider),
  });
  const addressHash = keccak256(toBytes(ownerAddress));
  const typed = {
    domain: {
      name: "Standardized Secret Derivation",
      version: "1",
      verifyingContract: zeroAddress,
      salt: keccak256(toHex(APP_IDENTIFIER)),
    },
    message: {
      addressHash,
      purpose:
        "This signature is used to deterministically derive application-specific secrets from your master seed. It is not a transaction and will not cost any gas.",
    },
    primaryType: "SecretDerivation",
    types: {
      SecretDerivation: [
        { name: "purpose", type: "string" },
        { name: "addressHash", type: "bytes32" },
      ],
    },
  } as const;
  const signature = await wallet.signTypedData(typed);
  if (
    (await recoverTypedDataAddress({ ...typed, signature })).toLowerCase() !==
    ownerAddress.toLowerCase()
  )
    throw Error("The signature did not match your wallet.");
  // Reject non-repeatable key derivation before accepting first deposits.
  await checkSigner(
    localStorage,
    ownerAddress,
    keccak256(signature),
    async () => (await wallet.signTypedData(typed)) === signature,
  );
  const keys = new CryptoService().deriveKeysFromSignature({
    signature,
    signerAddress: ownerAddress,
    addressHash,
    revocableKeyIndex: "0x0",
  });
  const orderKey = keccak256(
    toHex("mintshade-orders-1:" + keys.viewingPrivateKey),
  );
  const prefix = migrateWalletStorage(localStorage, ownerAddress, orderKey);
  const local = new LocalStorageService({ prefix });
  const publicClient = createPublicClient({
    chain: bsc,
    transport: bscTransport(rpcUrl),
  });

  const quotes = depositQuotes(publicClient);
  const sdkReader = { ...publicClient, readContract: quotes.readContract };
  type History = Awaited<ReturnType<typeof readBscHistory>>;
  function buildSession(history?: History) {
    return PoolSessionBuilder.fromConfig({
      ...history,
      chainId: 56,
      ownerAddress,
      deployment,
      deploymentBlock: toHex(deploymentBlock),
      rpcUrl,
      protocolKeys: { ...keys, revocableKeyIndex: "0x0" },
      aspUrl,
      relayers: [relayer],
      walletInteractor: { type: "EIP1193", provider },
    })
      .withRpcInteractor(
        new WalletReads({
          chunkSize: rpcUrl === defaultRpc ? logPage : undefined,
          // The SDK pins viem 2.45. Its Chain type differs from the app's viem
          // 2.57 type. Both use the same public RPC read methods.
          publicClient: sdkReader as unknown as ConstructorParameters<
            typeof ViemRPCInteractor
          >[0]["publicClient"],
          minFromBlock: deploymentBlock,
        }),
      )
      .withEncryptedStorage({
        inner: {
          get: <T>(key: string) => local.get<T>(sdkRecord(key)),
          set: <T>(key: string, value: T) => local.set(sdkRecord(key), value),
          delete: (key: string) => local.delete(sdkRecord(key)),
          clear: () => local.clear(),
        },
        passphrase: keys.viewingPrivateKey,
      })
      .withCircuitArtifacts(circuits)
      .withSwapQuoteProvider(
        new LiFiSwapQuoteProvider({ integrator: "mintshade" }),
      )
      .withYieldDeployment({
        ppRouter: router,
        ppUSDC: share,
        ppUSDCDecimals: 18,
        underlying: usdt,
        underlyingDecimals: 18,
        underlyingSymbol: "USDT",
        zap: "0xc0FBB5D5936a6f089C1B30Ff0Fd0BEAd27b9F766",
      })
      .create();
  }
  // A temporary snapshot failure must not lock users out of their encrypted
  // records. Retry before proving. An explicit archive RPC can replay directly.
  const sharedRpc = rpcUrl === defaultRpc;
  const initial = sharedRpc
    ? await readBscHistory(publicClient).catch(() => undefined)
    : undefined;
  let session = await buildSession(initial);
  async function ensureHistory() {
    if (!sharedRpc) return;
    const state = session.exportStateLeafCache();
    const keys = session.exportKeystoreLeafCache();
    const head = await publicClient.getBlockNumber({ cacheTime: 0 });
    if (
      state &&
      keys &&
      [state, keys].every(
        (cache) =>
          cache.toBlock <= head && head - cache.toBlock < maxHistoryRange,
      )
    )
      return;
    const history = await readBscHistory(publicClient).catch(() => {
      throw Error(
        "BNB history could not be verified. Retry review shortly. No transaction was sent.",
      );
    });
    await check();
    session = await buildSession(history);
  }
  async function quoteDeposit(value: bigint) {
    if (!(session instanceof EvmPoolSession) || !session.yield)
      throw Error("Yield deployment unavailable.");
    const service = session.yield.deposit;
    return quotes.size(value, (amount) => service.sizeSharesForBudget(amount));
  }
  async function prepare(
    mode: string,
    token: keyof typeof tokens,
    amount: string,
    destination: string,
    request?: PaymentRequest,
    receiptCommitment?: string,
  ) {
    await check();
    const tokenId = tokens[token];
    const value = units(amount);
    if (request) {
      assertRequestLive(request);
      if (
        mode !== "Pay" ||
        request.tokenId !== tokenId ||
        BigInt(request.amount) !== value
      )
        throw Error("Payment details differ from the original request.");
    } else if (mode === "Pay") throw Error("Missing payment request.");
    if ((mode === "Deposit" || mode === "Swap") && token !== "BNB")
      throw Error("This operation requires BNB.");
    if (mode === "Redeem" && token !== "ppUSDT")
      throw Error("Redemption requires ppUSDT shares.");
    if (!(await session.isKeystoreRegistered()))
      throw Error("Register your wallet before transacting.");
    if (mode === "Deposit") {
      if (value < parseUnits("0.02", 18))
        throw Error("Minimum deposit is 0.02 BNB.");
      const proof = await session.prepareDeposit({
        tokenId: native,
        value: toHex(value),
      });
      return {
        summary: amount + " BNB · public deposit plus network gas",
        send: async () => {
          await check();
          return confirmedHash(await session.executeDeposit(proof));
        },
      };
    }
    if (mode === "Earn") {
      if (!(session instanceof EvmPoolSession) || !session.yield)
        throw Error("Yield deployment unavailable.");
      const service = session.yield.deposit;
      const budget = await quoteDeposit(value);
      if (budget.shares < parseUnits("10", 18))
        throw Error("Budget must cover at least 10 ppUSDT shares.");
      const plan = await service.prepareYieldDeposit({
        value: budget.shares,
        maxUnderlyingIn: value,
      });
      validateYieldDeposit(plan, value);
      return {
        summary:
          "Up to " +
          amount +
          " USDT for " +
          formatUnits(plan.sharesValue, 18) +
          " ppUSDT. " +
          plan.approvalTxs.length +
          " approval(s) and one deposit, plus gas.",
        send: async () => {
          // The prepared yield transaction targets the router, not the pool entrypoint.
          const reader = createPublicClient({
            chain: bsc,
            transport: bscTransport(rpcUrl),
          });
          validateYieldDeposit(plan, value);
          for (const approval of plan.approvalTxs) {
            const parsed = decodeFunctionData({
              abi: erc20Abi,
              data: approval.data,
            });
            if (
              approval.to.toLowerCase() !== usdt.toLowerCase() ||
              parsed.functionName !== "approve" ||
              parsed.args[0].toLowerCase() !== router.toLowerCase() ||
              parsed.args[1] > value
            )
              throw Error("Unexpected allowance request.");
          }
          let hash;
          for (const tx of [...plan.approvalTxs, plan.depositTx]) {
            await check();
            if (BigInt(tx.value) !== 0n)
              throw Error("Unexpected native transfer.");
            hash = await wallet.sendTransaction({
              to: tx.to,
              data: tx.data,
              value: 0n,
            });
            const receipt = await reader.waitForTransactionReceipt({ hash });
            if (receipt.status !== "success")
              throw Error(
                "Transaction reverted. Inspect the wallet history before retrying.",
              );
            if (tx === plan.depositTx) {
              verifyYieldReceipt(receipt.logs, plan);
              hash = receipt.transactionHash;
            }
          }
          if (!hash) throw Error("Missing deposit transaction.");
          try {
            await session.addNotes([
              { pendingNote: plan.pendingNote, txHash: hash },
            ]);
          } catch {
            throw Error(
              "Deposit confirmed. Sync your notes to update the balance. Do not deposit again.",
            );
          }
          return hash;
        },
      };
    }
    await ensureHistory();
    const notes = (await session.exportAccount()).notes;
    const note = selectNote(
      receiptCommitment
        ? notes.filter((n) => n.commitment === receiptCommitment)
        : notes,
      token,
      value,
    );
    const spend = {
      token,
      value,
      balance: BigInt(note.value),
      commitment: note.commitment,
    };
    // Withdrawals and swaps return just a receipt. In SDK 1.1.0 a successful
    // receipt alone can still mean the input nullifier was absent. The SDK
    // marks the input spent only after checking the PoolVault event.
    async function confirmedSpend(receipt: {
      status: boolean;
      txHash: string;
    }) {
      const hash = confirmedHash(receipt);
      const { notes } = await session.exportAccount();
      if (
        !notes.some(
          (n) => n.commitment === note.commitment && n.status === "SPENT",
        )
      )
        throw Error(
          "Receipt did not confirm the selected note. Sync and verify the transaction before retrying.",
        );
      return hash;
    }
    const common = {
      inputCommitments: [note.commitment],
      amount: toHex(value),
      tokenId,
    };
    const summary = amount + " " + token;
    const feeSummary = (fee: bigint) =>
      " · relay fee " +
      formatUnits(fee, 18) +
      " " +
      token +
      " · total " +
      formatUnits(value + fee, 18) +
      " " +
      token;
    if (request || mode === "Send") {
      if (!request && (!isAddress(destination) || destination === zeroAddress))
        throw Error("Enter a valid recipient address.");
      const ready = request
        ? await session.prepareFulfillPaymentRequest({
            paymentRequest: request,
            inputCommitments: common.inputCommitments,
          })
        : await session.prepareTransfer({
            ...common,
            recipientDiscoveryData: { evmAddress: destination as Address },
          });
      const opt = ready.relayOptions[0];
      if (!opt)
        throw Error(
          "No relayer quote available. Check your connection and try again.",
        );
      if (request) assertRequestLive(request);
      const validate = () =>
        relayGuard.transfer(opt, spend, request ?? (destination as Address));
      const fee = await validate();
      const recipient = request
        ? " · request " + request.paymentId.slice(0, 14) + "…"
        : " to " + destination;
      return {
        summary: summary + recipient + feeSummary(fee),
        relayDeadline: opt.selectedQuote.quote.feeCommitment.expiration,
        send: async () => {
          await check();
          if (request) assertRequestLive(request);
          await validate();
          const result = await session.relayTransfer(opt);
          const hash = confirmedHash(result.txReceipt);
          if (!result.spentNullifiersConfirmed)
            throw Error(
              "Receipt did not confirm the expected notes. Sync and verify with the recipient before retrying.",
            );
          return hash;
        },
      };
    }
    if (!isAddress(destination) || destination === zeroAddress)
      throw Error("Enter a valid recipient address.");
    const recipientAddress = destination;
    if (mode === "Redeem") {
      if (!(session instanceof EvmPoolSession) || !session.yield)
        throw Error("Yield redemption is unavailable.");
      const plan = await session.yield.withdraw.prepareYieldWithdraw({
        inputCommitments: common.inputCommitments,
        amount: value,
        amountOut: value,
        recipient: recipientAddress,
        slippageBps: 50n,
      });
      const { withdrawTx: tx, minUnderlyingOut: floor } = plan;
      const {
        args: [proof, processor, , minimum],
      } = decodeFunctionData({
        abi: PP_ROUTER_WITHDRAW_ABI,
        data: tx.data,
      });
      const [route] = decodeAbiParameters(PAYOUT_ROUTING_ABI, processor.data);
      const [nullifiers, outputs, , , , released] = proof.pubSignals;
      if (
        tx.to.toLowerCase() !== router.toLowerCase() ||
        BigInt(tx.value) !== 0n ||
        processor.processor.toLowerCase() !== router.toLowerCase() ||
        route.recipient.toLowerCase() !== recipientAddress.toLowerCase() ||
        route.feeAmount !== 0n ||
        route.nativeGas !== 0n ||
        floor <= 0n ||
        minimum !== floor ||
        released[0] !== value ||
        nullifiers.length !== 1 ||
        plan.spentNotes[0]?.commitment !== note.commitment ||
        !plan.changePendingNotes.every((n) =>
          outputs.includes(BigInt(n.commitment)),
        )
      )
        throw Error("Unexpected redemption route or share amount.");
      const reader = createPublicClient({
        chain: bsc,
        transport: bscTransport(rpcUrl),
      });
      const sendTx = { to: tx.to, data: tx.data, value: 0n };
      await reader.call({ ...sendTx, account: ownerAddress });
      return {
        summary:
          summary +
          " for at least " +
          formatUnits(floor, 18) +
          " USDT to " +
          recipientAddress +
          " · 0.5% slippage limit. Direct public transaction. Your wallet, recipient and payout will be visible. BNB gas applies.",
        send: async () => {
          await check();
          const hash = await wallet.sendTransaction(sendTx);
          const receipt = await reader.waitForTransactionReceipt({ hash });
          if (receipt.status !== "success")
            throw Error(
              "Redemption reverted. Inspect your wallet history before retrying.",
            );
          // A replacement transaction or unrelated receipt must never retire a note.
          const events = parseEventLogs({
            abi: parseAbi([
              "event Transacted(uint256[] outputCommitments, uint256[] nullifierHashes, address indexed asset, uint256 withdrawnValue, address indexed caller)",
            ]),
            logs: receipt.logs.filter(
              (l) => l.address.toLowerCase() === vault.toLowerCase(),
            ),
          });
          if (
            !events.some(
              ({ args: e }) =>
                e.nullifierHashes.includes(nullifiers[0]) &&
                outputs.every((c) => e.outputCommitments.includes(c)) &&
                e.withdrawnValue === value &&
                e.asset.toLowerCase() === share.toLowerCase(),
            )
          )
            throw Error(
              "Redemption receipt did not confirm this note. Verify wallet history and sync before retrying.",
            );
          try {
            await session.addNotes(
              plan.changePendingNotes.map((pendingNote) => ({
                pendingNote,
                txHash: receipt.transactionHash,
              })),
            );
            await session.markNotesSpent([
              {
                commitment: note.commitment,
                spentAtBlock: toHex(receipt.blockNumber),
              },
            ]);
          } catch {
            throw Error(
              "Redemption confirmed. Sync your notes to update the balance. Do not send again.",
            );
          }
          return receipt.transactionHash;
        },
      };
    }
    if (mode === "Swap") {
      const selected = {
        ...common,
        outputToken: usdt as Address,
        recipientAddress,
      };
      const q = await session.prepareSwapQuote({
        ...selected,
        relayerInfo: {
          ...relayer,
          processorAddress: deployment.relaySwapsAddress,
        },
        slippage: 0.005,
        denyExchanges: ["fly"],
      });
      const validate = () => relayGuard.swap(q, spend, recipientAddress);
      const fee = await validate();
      return {
        relayDeadline: q.selectedQuote.quote.feeCommitment.expiration,
        summary:
          summary +
          " to at least " +
          formatUnits(BigInt(q.minOutputAmount), 18) +
          " USDT · relay fee " +
          formatUnits(fee, 18) +
          " " +
          token +
          " · public output to " +
          recipientAddress,
        send: async () => {
          await check();
          await validate();
          return confirmedSpend(
            await session.relayWithdrawAndSwap({
              ...selected,
              amount: q.netAmount,
              minOutputAmount: q.minOutputAmount,
              swapCalldata: q.swapCalldata,
              selectedQuote: q.selectedQuote,
              swapTarget: q.swapTarget,
              approvalAddress: q.approvalAddress,
              dustRecipient: q.dustRecipient,
            }),
          );
        },
      };
    }
    if (mode === "Withdraw") {
      const ready = await session.prepareWithdraw({
        ...common,
        recipientAddress,
      });
      const opt = ready.relayerOptions[0];
      if (!opt) throw Error("No relayer quote available.");
      const validate = () => relayGuard.withdraw(opt, spend, recipientAddress);
      const fee = await validate();
      return {
        relayDeadline: opt.selectedQuote.quote.feeCommitment.expiration,
        summary: summary + " to " + recipientAddress + feeSummary(fee),
        send: async () => {
          await check();
          await validate();
          return confirmedSpend(await session.relayWithdraw(opt));
        },
      };
    }
    throw Error("Unsupported operation.");
  }
  return {
    ownerAddress,
    quoteDeposit,
    async publicFunds() {
      await check();
      const blockNumber = await publicClient.getBlockNumber({ cacheTime: 0 });
      const [bnb, stable] = await Promise.all([
        publicClient.getBalance({ address: ownerAddress, blockNumber }),
        publicClient.readContract({
          address: usdt,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [ownerAddress],
          blockNumber,
        }),
      ]);
      return { bnb, usdt: stable, blockNumber };
    },
    async registrationCost() {
      await check();
      const plan = await session.prepareRegisterKeystore();
      if (plan.alreadyRegistered)
        throw Error("Already registered. Sync your wallet.");
      const calls = [plan.keystoreCalldata, plan.viewingKeyCalldata].filter(
        (tx) => tx !== null,
      );
      if (
        !calls.length ||
        calls.some(
          (tx) =>
            tx.to.toLowerCase() !== keystore.toLowerCase() ||
            BigInt(tx.value) !== 0n,
        )
      )
        throw Error("Unexpected registration plan.");
      const [gasPrice, balance, ...units] = await Promise.all([
        publicClient.getGasPrice(),
        publicClient.getBalance({ address: ownerAddress }),
        ...calls.map((tx) =>
          publicClient.estimateGas({
            account: ownerAddress,
            to: keystore,
            data: tx.data,
            value: 0n,
          }),
        ),
      ]);
      const cost = units.reduce((sum, n) => sum + n, 0n) * gasPrice;
      if (cost <= 0n) throw Error("Gas quote unavailable.");
      return { count: calls.length, cost, balance };
    },
    get session() {
      return session;
    },
    prepare,
    check,
    orderKey,
  };
}
export type Account = Awaited<ReturnType<typeof unlock>>;
// Offline demonstration with fresh synthetic witness fields. Never submitted.
export async function checkDemoProof() {
  const { ProofService, Groth16Prover } =
    await import("@0xbow/privacy-pools-v2-sdk");
  const engine = new ProofService({
    circuitArtifacts: circuits,
    groth16Prover: new Groth16Prover(),
  });
  const rng = new CryptoService();
  const result = await engine.proveDeposit({
    tokenId: native,
    value: toHex(parseUnits("0.02", 18)),
    context: "0x01",
    noteAddressHash: rng.generateSecret(),
    depositSecret: rng.generateSecret(),
  });
  if (!(await engine.verifyDeposit(result)))
    throw Error("Unable to verify deposit proof.");
  return {
    count: result.publicSignals.length,
    mainnet: () => checkChain(engine.formatForChain(result), rpcUrl),
  };
}
