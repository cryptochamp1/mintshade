import { keccak256, toHex } from "viem";

// Persist a continuity check without putting the public address or signature in
// a key. A known address can still be matched against this pseudonymous slot.
const slot = (address: string) =>
  "mintshade.continuity.v2:" +
  keccak256(toHex("mintshade:56:continuity:" + address.toLowerCase()));
const oldSlot = (address: string) =>
  "mintshade.signer:" + address.toLowerCase();
const mismatch =
  "Wallet signature differs from the previous session. Use the original signer.";

export async function checkSigner(
  storage: Storage,
  address: string,
  signatureId: string,
  repeat: () => Promise<boolean>,
) {
  const legacy = oldSlot(address),
    key = slot(address);
  const first = storage.getItem(legacy),
    current = storage.getItem(key);
  if (first === null && current === null && !(await repeat()))
    throw Error(
      "This wallet did not return a repeatable signature. Use a compatible signer.",
    );
  // Check both again after the wallet prompt, including changes from other tabs.
  for (const stored of [
    first,
    current,
    storage.getItem(legacy),
    storage.getItem(key),
  ]) {
    if (stored !== null && stored !== signatureId) throw Error(mismatch);
  }
  if (storage.getItem(key) === null) storage.setItem(key, signatureId);
  if (storage.getItem(key) !== signatureId) throw Error(mismatch);
  if (first !== null) storage.removeItem(legacy);
}

// Keep encrypted SDK, receipt and merchant records available after upgrading.
// Different record types use separate wallet-derived storage namespaces.
export const walletSlot = (kind: string, orderKey: string) =>
  keccak256(toHex("mintshade:56:storage:" + kind + ":" + orderKey));
export const receiptsPrefix = (orderKey: string) =>
  "mintshade.receipts.v2:56:" + walletSlot("receipts", orderKey) + ":";
export const merchantKey = (orderKey: string) =>
  "mintshade.merchant.v2:56:" + walletSlot("merchant", orderKey);

// The SDK authenticates the original record name when encrypting. Map names
// only at the inner persistence boundary, after encryption and before storage.
export const sdkRecord = (key: string) => walletSlot("sdk-record", key);
export function migrateWalletStorage(
  storage: Storage,
  address: string,
  orderKey: string,
) {
  const account = address.toLowerCase();
  const sdk = "mintshade:v3:56:" + walletSlot("sdk", orderKey) + ":";
  const oldSdk = "mintshade:v2:56:" + account + "::";
  const oldOrders = "mintshade.receipts.v1:56:" + account + ":";
  const oldIdentity = "mintshade.merchant.v1:56:" + account;
  const orders = receiptsPrefix(orderKey);
  for (const key of Object.keys(storage)) {
    const next =
      key === oldIdentity
        ? merchantKey(orderKey)
        : key.startsWith(oldSdk)
          ? sdk + ":" + sdkRecord(key.slice(oldSdk.length))
          : key.startsWith(oldOrders)
            ? orders + key.slice(oldOrders.length)
            : null;
    if (!next) continue;
    const value = storage.getItem(key);
    if (value === null) continue;
    if (storage.getItem(next) === null) storage.setItem(next, value);
    if (storage.getItem(next) !== value || storage.getItem(key) !== value)
      throw Error(
        "Conflicting local wallet records. Keep both copies and check your backup before continuing.",
      );
    storage.removeItem(key);
  }
  return sdk;
}
