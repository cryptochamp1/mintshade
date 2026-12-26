import * as Secure from "expo-secure-store";
import * as Crypto from "expo-crypto";
import * as Files from "expo-file-system";
import { gcm } from "@noble/ciphers/aes";
import {
  bytesToHex,
  hexToBytes,
  utf8ToBytes,
  bytesToUtf8,
} from "@noble/ciphers/utils";
import { eventRow, validAddress, type EventRow } from "./policy";

const file = Files.documentDirectory + "recent.enc",
  alias = "mintshade.v1.activity";
const opts = { keychainAccessible: Secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let queue = Promise.resolve();
function serialize<T>(fn: () => Promise<T>) {
  const work = queue.then(fn);
  queue = work.then(
    () => {},
    () => {},
  );
  return work;
}
export function clearRecords() {
  return serialize(async () => {
    await Secure.deleteItemAsync(alias);
    await Files.deleteAsync(file, { idempotent: true });
  });
}
export function cacheRecords(address: string, events: EventRow[]) {
  return serialize(async () => {
    if (!validAddress(address)) throw Error("No account");
    let secret = await Secure.getItemAsync(alias);
    if (!secret) {
      secret = bytesToHex(await Crypto.getRandomBytesAsync(32));
      await Secure.setItemAsync(alias, secret, opts);
    }
    const iv = await Crypto.getRandomBytesAsync(12);
    const cipher = gcm(hexToBytes(secret), iv);
    const bytes = cipher.encrypt(
      utf8ToBytes(JSON.stringify({ address, events: events.slice(0, 50) })),
    );
    await Files.writeAsStringAsync(file, bytesToHex(iv) + bytesToHex(bytes));
  });
}
export function readRecords() {
  return serialize(async () => {
    const secret = await Secure.getItemAsync(alias);
    if (!secret || !(await Files.getInfoAsync(file)).exists) return null;
    const raw = await Files.readAsStringAsync(file);
    const bytes = gcm(hexToBytes(secret), hexToBytes(raw.slice(0, 24))).decrypt(
      hexToBytes(raw.slice(24)),
    );
    const data = JSON.parse(bytesToUtf8(bytes));
    if (!validAddress(data.address) || !Array.isArray(data.events))
      throw Error("Invalid records");
    return {
      address: data.address,
      events: data.events
        .map((r: EventRow) => eventRow(r, r.time))
        .filter(Boolean) as EventRow[],
    };
  });
}
