// Offline end-to-end SDK interoperability check. The input note, registration,
// ASP membership and pool tree exist only in memory. The explicit --verify-bnb
// option calls the verifier contract read-only with synthetic public inputs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { toHex } from "viem";
import { fee, offlineRelay, txHash } from "./relay-fixture.mjs";
import {
  AddressSchema,
  COMMITMENT_LEAF_TAG,
  CryptoService,
  DEFAULT_CIRCUIT_MANIFEST,
  EvmAddressEqualityComparator,
  EvmAddressFieldConverter,
  EvmContextHashService,
  EvmPayoutRoutingCodec,
  EvmPoolVaultChainAdapter,
  Groth16Prover,
  KeystoreManager,
  MerkleService,
  NoteComputationService,
  NoteDiscoveryService,
  NoteManager,
  PaymentRequestService,
  PoolSessionTransfer,
  PoseidonHashService,
  ProofService,
  TransactOrchestrator,
  WitnessPreparationService,
  decodeNoteData,
} from "@0xbow/privacy-pools-v2-sdk";
import {
  encodeRequest,
  decodeRequest,
  share,
  units,
} from "../src/paymentTerms.ts";

async function artifact(name, path, checksum) {
  assert.equal(name, "transact_1x2");
  const data = await readFile(
    new URL("../public/circuits/" + name + "/" + path, import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(data).digest("hex"),
    DEFAULT_CIRCUIT_MANIFEST[name][checksum],
  );
  return new Uint8Array(data);
}
async function fixture() {
  const cryptoService = new CryptoService();
  const hashService = await PoseidonHashService.create();
  const noteComputationService = new NoteComputationService({
    hashService,
    cryptoService,
  });
  const addressFieldConverter = new EvmAddressFieldConverter();
  const common = {
    cryptoService,
    hashService,
    noteComputationService,
    addressFieldConverter,
    addressSchema: AddressSchema,
  };
  function account() {
    const keys = cryptoService.generateEphemeralKeyPair();
    return new KeystoreManager({
      viewingPublicKey: keys.publicKey,
      viewingPrivateKey: keys.privateKey,
      privateNullifyingKey: cryptoService.generateSecret(),
      privateRevocableKey: cryptoService.generateSecret(),
      revocableKeyIndex: "0x0",
    });
  }
  return { common, account };
}

export async function provePayment(
  paymentRequest,
  ownerAddress = "0x1111111111111111111111111111111111111111",
  withRelay = false,
) {
  const { common, account } = await fixture();
  const { cryptoService, hashService, noteComputationService } = common;
  const contractAddress = "0x3333333333333333333333333333333333333333";
  const keystoreManager = account();
  assert.equal(paymentRequest.tokenId, share);
  assert.equal(paymentRequest.noteAddressHashes.length, 1);
  assert.ok(
    BigInt(paymentRequest.amount) > 0n &&
      BigInt(paymentRequest.amount) < units("50"),
  );

  // One synthetic ppUSDT note and the three corresponding tree snapshots.
  const noteSecret = cryptoService.generateSecret();
  const noteAddressHash = noteComputationService.computeNoteAddressHash(
    ownerAddress,
    noteSecret,
  );
  const value = toHex(units("50"));
  const depositSecret = cryptoService.generateSecret();
  const label = noteComputationService.computeLabel(
    noteComputationService.computePrecommitment(noteAddressHash, share, value),
    depositSecret,
  );
  const commitment = noteComputationService.computeFullCommitment({
    noteAddressHash,
    tokenId: share,
    value,
    label,
  });
  const timestamp = toHex(1790000000n);
  const noteManager = new NoteManager({ addressSchema: AddressSchema });
  noteManager.addNote({
    noteAddressHash,
    commitment,
    value,
    tokenId: share,
    label,
    status: "ACTIVE",
    ownerAddress,
    noteSecret,
    depositSecret,
    isOwned: true,
    createdAtBlock: timestamp,
    spentAtBlock: null,
    txHash: toHex(1n, { size: 32 }),
  });
  const nullifyingKeyHash = hashService.hash([
    keystoreManager.getPrivateNullifyingKey(),
  ]);
  const authDigest = noteComputationService.computeAuthDigest(
    keystoreManager.getPrivateRevocableKey(),
  );
  const keystoreLeaf = hashService.hash([
    ownerAddress,
    nullifyingKeyHash,
    authDigest,
  ]);
  const stateLeaf = hashService.hash([
    COMMITMENT_LEAF_TAG,
    commitment,
    timestamp,
  ]);
  const aspLeaf = noteComputationService.computeLabelHash(label);
  const tree = (leaf) => [leaf, cryptoService.generateSecret()];
  const stateLeaves = tree(stateLeaf),
    keystoreLeaves = tree(keystoreLeaf),
    aspLeaves = tree(aspLeaf);
  const keystoreInteractor = {
    getNullifyingKeyHash: async () => nullifyingKeyHash,
    getKeystoreLeaves: async () => keystoreLeaves,
  };
  const adapter = new EvmPoolVaultChainAdapter({
    contractAddress,
    rpcInteractor: {},
  });
  let notesData;
  const poolVaultInteractor = {
    getAddress: () => contractAddress,
    extractSpentNullifiers: (logs) => adapter.extractSpentNullifiers(logs),
    getCommitmentTimestamp: async () => timestamp,
    getStateLeaves: async () => stateLeaves,
    encodeTransact: async (...args) => {
      notesData = args[3];
      return adapter.encodeTransact(...args);
    },
  };
  const merkleService = new MerkleService({ hashService });
  const witnessPreparationService = new WitnessPreparationService({
    ...common,
    merkleService,
  });
  const prover = new ProofService({
    groth16Prover: new Groth16Prover(),
    circuitArtifacts: {
      getWasm: (n) => artifact(n, n + "_js/" + n + ".wasm", "wasmSha256"),
      getProvingKey: (n) =>
        artifact(n, "groth16_pkey.zkey", "provingKeySha256"),
      getVerificationKey: (n) =>
        artifact(n, "groth16_vkey.json", "verificationKeySha256"),
    },
  });
  // Keep the SDK's raw proof for verifyTransact before it is encoded to EVM calldata.
  let proof;
  const proofService = {
    proveTransact: async (...args) =>
      (proof = await prover.proveTransact(...args)),
    formatForChain: (result) => prover.formatForChain(result),
  };
  const core = new TransactOrchestrator({
    ...common,
    ownerAddress,
    noteManager,
    keystoreManager,
    keystoreInteractor,
    poolVaultInteractor,
    proofService,
    witnessPreparationService,
    aspClient: { getAssociationSetLeaves: async () => aspLeaves },
    addressEqualityComparator: new EvmAddressEqualityComparator(),
    contextHashService: new EvmContextHashService(),
    payoutRoutingCodec: new EvmPayoutRoutingCodec(),
  });
  const relay = withRelay ? offlineRelay(contractAddress) : undefined;
  const payer = new PoolSessionTransfer({
    ...common,
    core,
    ownerAddress,
    keystoreInteractor,
    relayerInteractor: relay?.relayerInteractor ?? {
      getRelayers: async () => [],
    },
    rpcInteractor: relay?.rpcInteractor,
  });
  const ready = await payer.prepareFulfillPaymentRequest({
    paymentRequest,
    inputCommitments: [commitment],
  });
  let executeOptions = ready.executeOptions;
  if (relay) {
    const [opt] = ready.relayOptions;
    const quoted = await relay.guard.transfer(
      opt,
      {
        token: "ppUSDT",
        value: BigInt(paymentRequest.amount),
        balance: BigInt(value),
        commitment,
      },
      paymentRequest,
    );
    assert.equal(quoted, fee);
    // The SDK creates a second proof for the signed fee at relay time.
    // Keep the exact outputs which went over the synthetic HTTP transport.
    const prepare = core.prepareTransact.bind(core);
    core.prepareTransact = async (...args) =>
      (executeOptions = await prepare(...args));
    const result = await payer.relayTransfer(opt);
    assert.equal(result.txReceipt.txHash, txHash);
    assert.equal(result.spentNullifiersConfirmed, true);
    assert.equal(noteManager.getNote(commitment).status, "SPENT");
    assert.equal(
      noteManager.getNote(executeOptions.changePendingNotes[0].commitment)
        .status,
      "ACTIVE",
    );
    assert.deepEqual(relay.submitted().noteData, notesData);
    assert.deepEqual(relay.submitted().proof, {
      ...proof.proof,
      publicSignals: proof.publicSignals,
    });
  }
  assert.equal(await prover.verifyTransact(proof, 1, 2), true);
  // SDK public signals start with the spent nullifier, then change and recipient commitments.
  assert.equal(
    BigInt(proof.publicSignals[1]),
    BigInt(executeOptions.changePendingNotes[0].commitment),
  );
  assert.equal(
    BigInt(proof.publicSignals[2]),
    BigInt(executeOptions.recipientPendingNotes[0].commitment),
  );
  assert.equal(executeOptions.transactTx.to, contractAddress);
  assert.equal(executeOptions.spentNotes[0].commitment, commitment);
  assert.equal(
    BigInt(executeOptions.changePendingNotes[0].value),
    units("50") - BigInt(paymentRequest.amount) - (relay ? fee : 0n),
  );
  assert.equal(
    BigInt(executeOptions.recipientPendingNotes[0].value),
    BigInt(paymentRequest.amount),
  );
  assert.equal(notesData.length, 2);

  return {
    notesData,
    executeOptions,
    proof,
    formattedProof: prover.formatForChain(proof),
    blockTimestamp: timestamp,
    leaves: [aspLeaf],
    aspLeaves,
    stateLeaves,
    keystoreLeaves,
  };
}

async function main() {
  const { common, account } = await fixture();
  const { noteComputationService } = common;
  const merchant = "0x2222222222222222222222222222222222222222";
  const requests = new PaymentRequestService({
    ...common,
    ownerAddress: merchant,
    keystoreManager: account(),
    storageAdapter: { saveState: async () => {} },
  });
  const invoice = await requests.generate({
    tokenId: share,
    amount: toHex(units("39")),
    slots: 1,
  });
  const paymentRequest = decodeRequest(encodeRequest(invoice));

  const { notesData, executeOptions, formattedProof } = await provePayment(
    paymentRequest,
    undefined,
    true,
  );
  const events = notesData.map(({ hint, data }) => ({
    hint,
    ...decodeNoteData(data),
    txHash: toHex(2n, { size: 32 }),
    blockNumber: "0x2",
  }));
  const scanner = new NoteDiscoveryService(common);
  assert.deepEqual(scanner.scanPaymentRequests(events, [paymentRequest]), []);
  const found = scanner.scanPaymentRequests(
    events,
    await requests.getScannableRequests(),
  );
  assert.equal(found.length, 1);
  const note = found[0];
  assert.equal(note.paymentId, invoice.paymentId);
  assert.equal(
    note.commitment,
    executeOptions.recipientPendingNotes[0].commitment,
  );
  assert.equal(BigInt(note.value), BigInt(invoice.amount));
  assert.equal(note.tokenId.toLowerCase(), share.toLowerCase());
  const slot = noteComputationService.computeNoteAddressHash(
    merchant,
    note.noteSecret,
  );
  assert.equal(slot, invoice.noteAddressHashes[0]);
  await requests.markFulfilled(note.paymentId, {
    commitment: note.commitment,
    value: note.value,
    noteAddressHash: slot,
  });
  assert.equal(invoice.status, "FULFILLED");
  console.log(
    "PASS: SDK transact_1x2 proof verified locally. Synthetic 50 ppUSDT input, 39 ppUSDT invoice discovered, 0.025 ppUSDT synthetic relay fee, 10.975 ppUSDT change. Mock relay and receipt. No transfer was submitted.",
  );
  if (process.argv.includes("--verify-bnb")) {
    const { checkTransfer } = await import("../src/checkTransfer.mjs");
    console.log(
      JSON.stringify(
        await checkTransfer(formattedProof, process.env.BSC_RPC),
        null,
        2,
      ),
    );
  }
}
// snarkjs workers remain active after verification, so finish the standalone process.
if (import.meta.main)
  main()
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
