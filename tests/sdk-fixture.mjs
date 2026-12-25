// Offline SDK services for synthetic identities and simulated vault events.
import {
  AddressSchema,
  CryptoService,
  NoteComputationService,
  decodeNoteData,
  EvmAddressEqualityComparator,
  EvmAddressFieldConverter,
  NoteDiscoveryService,
  PoolSessionNoteDiscovery,
  InMemoryStorageService,
  PaymentRequestService,
  PoolSessionExport,
  PoolSessionTransfer,
  NoteManager,
  NoteStorageAdapter,
  PaymentRequestStorageAdapter,
  KeystoreManager,
} from "@0xbow/privacy-pools-v2-sdk";
import { keccak256, toHex } from "viem";

export function identity(ownerAddress) {
  const cryptoService = new CryptoService();
  const pair = cryptoService.generateEphemeralKeyPair();
  const protocolKeys = {
    viewingPrivateKey: pair.privateKey,
    viewingPublicKey: pair.publicKey,
    privateNullifyingKey: cryptoService.generateSecret(),
    privateRevocableKey: cryptoService.generateSecret(),
    revocableKeyIndex: "0x0",
  };
  return {
    ownerAddress,
    protocolKeys,
    cryptoService,
    orderKey: keccak256(
      toHex("mintshade-orders-1:" + protocolKeys.viewingPrivateKey),
    ),
  };
}

export function profile(who, hashService, vault) {
  const { ownerAddress, cryptoService, protocolKeys, orderKey } = who;
  const storage = new InMemoryStorageService();
  const computation = new NoteComputationService({
    hashService,
    cryptoService,
  });
  const base = {
    ownerAddress,
    chainId: 56,
    addressSchema: AddressSchema,
    noteComputationService: computation,
    hashService,
    cryptoService,
    keystoreManager: new KeystoreManager(protocolKeys),
    addressFieldConverter: new EvmAddressFieldConverter(),
    addressEqualityComparator: new EvmAddressEqualityComparator(),
  };
  const paymentRequestService = new PaymentRequestService({
    ...base,
    storageAdapter: new PaymentRequestStorageAdapter(56, storage, ownerAddress),
  });
  const noteManager = new NoteManager(
    {},
    { storageAdapter: new NoteStorageAdapter(56, storage, ownerAddress) },
  );
  const context = { ...base, noteManager, paymentRequestService };
  const discovery = new PoolSessionNoteDiscovery({
    ...context,
    noteDiscoveryService: new NoteDiscoveryService(base),
    poolVaultInteractor: vault,
    aspClient: { getAssociationSetLeaves: async () => vault.leaves },
    aspDataProvider: {
      getNoteEvents: async () => null,
      getEventSnapshot: async () => {
        throw new Error("Use local fixture events");
      },
    },
  });
  const transfer = new PoolSessionTransfer(context);
  const session = new PoolSessionExport(context);
  session.generatePaymentRequest =
    transfer.generatePaymentRequest.bind(transfer);
  return {
    ownerAddress,
    orderKey,
    session,
    computation,
    discovery,
    check: async () => {},
  };
}

// This is the SDK blind-payload path used by TransactOrchestrator. The sender
// uses the public request only and never receives the merchant's note secret.
export function encryptedTransfer(sender, request, amount = request.amount) {
  const payload = {
    label: new CryptoService().generateSecret(),
    noteAddressHash: request.noteAddressHashes[0],
    value: amount,
    tokenId: request.tokenId,
  };
  const commitment = sender.computation.computeFullCommitment(payload);
  const { data, hint } = sender.computation.generatePaymentRequestNoteData(
    payload,
    request.paymentPubKey,
    request.tag,
  );
  const blockNumber = "0x8000000";
  const txHash = "0x" + "ab".repeat(32);
  const note = { ...decodeNoteData(data), hint, blockNumber, txHash };
  const transfer = {
    outputCommitments: [commitment],
    nullifierHashes: [],
    blockNumber,
    txHash,
  };
  return {
    commitment,
    data,
    hint,
    transfer,
    note,
    leaves: [sender.computation.computeLabelHash(payload.label)],
    getCurrentCursor: async () => blockNumber,
    getNoteEvents: async () => [note, note],
    getCommitmentTimestamp: async (c) =>
      c === commitment ? toHex(Math.floor(Date.now() / 1000)) : "0x0",
    resolveTokenId: async (t) => t,
    getTransactedEvents: async () => [transfer],
    getDepositedEvents: async () => [],
    getRagequitEvents: async () => [],
  };
}
