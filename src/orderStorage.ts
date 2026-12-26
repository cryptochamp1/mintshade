// Local encrypted attachments deliberately live outside the wallet key/value
// quota. No API token, decryption key or raw payload is written to IndexedDB.
const utf = new TextEncoder();
export function base64(data: Uint8Array) {
  let result = "";
  for (let i = 0; i < data.length; i += 16384)
    result += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(result);
}
export function bytes(value: string) {
  const raw = atob(value);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}
export const digest = async (value: string) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf.encode(value))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
async function db() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("mintshade.encrypted-files", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(Error("Close other app windows and try again."));
  });
}
export async function encryptedFile(
  key: string,
  value?: Uint8Array<ArrayBuffer>,
) {
  if (typeof indexedDB === "undefined") {
    if (typeof window !== "undefined")
      throw Error(
        "Encrypted file storage is unavailable. Use a browser with IndexedDB.",
      );
    // Standalone Node SDK tests supply their own in-memory localStorage.
    if (value) localStorage.setItem("mintshade.file:" + key, base64(value));
    const encoded = localStorage.getItem("mintshade.file:" + key);
    return encoded ? bytes(encoded) : undefined;
  }
  const store = await db();
  try {
    return await new Promise<Uint8Array<ArrayBuffer> | undefined>(
      (resolve, reject) => {
        const tx = store.transaction("files", value ? "readwrite" : "readonly");
        const files = tx.objectStore("files");
        const req = value ? files.put(value, key) : files.get(key);
        tx.oncomplete = () => resolve(value || req.result);
        tx.onabort = () =>
          reject(tx.error || Error("Check device storage and retry."));
      },
    );
  } finally {
    store.close();
  }
}
async function assetKey(key: string, ref: string) {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    utf.encode("file:" + key + ":" + ref),
  );
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function putAsset(secret: string, file: string) {
  const offset = file.indexOf(",");
  const mime = file.slice(0, offset);
  if (
    offset < 0 ||
    !/^data:(image\/(png|webp|jpeg)|application\/pdf|text\/plain|application\/octet-stream);base64$/.test(
      mime,
    )
  )
    throw Error("Invalid attachment type.");
  const data = bytes(file.slice(offset + 1));
  if (!data.length || data.length > 1200000)
    throw Error("Invalid attachment size.");
  const ref = await digest("mintshade.asset:" + secret + ":" + file);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf.encode(mime) },
    await assetKey(secret, ref),
    data,
  );
  const blob = new Uint8Array(12 + cipher.byteLength);
  blob.set(iv);
  blob.set(new Uint8Array(cipher), 12);
  await encryptedFile(ref, blob);
  return { ref, mime };
}
export type Attachment = Awaited<ReturnType<typeof putAsset>>;
export async function readAsset(
  secret: string,
  asset: Attachment,
  raw?: string,
) {
  const blob = raw === undefined ? await encryptedFile(asset.ref) : bytes(raw);
  if (!blob)
    throw Error(
      "Encrypted attachment missing. Restore a complete backup before delivery.",
    );
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: blob.slice(0, 12),
      additionalData: utf.encode(asset.mime),
    },
    await assetKey(secret, asset.ref),
    blob.slice(12),
  );
  const file = asset.mime + "," + base64(new Uint8Array(plain));
  if ((await digest("mintshade.asset:" + secret + ":" + file)) !== asset.ref)
    throw Error("Attachment verification failed.");
  return file;
}
export async function archiveFile(ref: string) {
  const data = await encryptedFile(ref);
  if (!data)
    throw Error("A private file is missing. Restore a previous backup.");
  return base64(data);
}
export async function restoreFile(ref: string, payload: string) {
  if (!/^[a-f0-9]{64}$/.test(ref)) throw Error("Invalid attachment reference.");
  await encryptedFile(ref, bytes(payload));
}

// The SDK seals account state separately. This outer envelope binds the complete
// order manifest and every encrypted attachment to the password and signer.
async function archiveKey(
  secret: string,
  password: string,
  salt: Uint8Array<ArrayBuffer>,
) {
  const seed = await crypto.subtle.importKey(
    "raw",
    utf.encode(secret + ":" + password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    seed,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function sealArchive(
  secret: string,
  password: string,
  manifest: unknown,
) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await archiveKey(secret, password, salt),
    utf.encode(JSON.stringify(manifest)),
  );
  return JSON.stringify({
    format: "mintshade-2",
    salt: base64(salt),
    iv: base64(iv),
    ciphertext: base64(new Uint8Array(cipher)),
  });
}
export async function openArchive(
  secret: string,
  password: string,
  data: { salt: string; iv: string; ciphertext: string },
) {
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes(data.iv) },
      await archiveKey(secret, password, bytes(data.salt)),
      bytes(data.ciphertext),
    );
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw Error("Backup did not verify. Check password, wallet and file.");
  }
}
