import { base64, bytes, digest, encryptedFile } from "./orderStorage.ts";
import type { Offer } from "./model.ts";
export const labels = {
  digital: "Digital download",
  license: "License key",
  access: "Access link",
  service: "Service",
  physical: "Physical product",
  donation: "Donation",
};
export type Product = keyof typeof labels;
export function productType(t: string | null): Product | undefined {
  if (!t) return;
  if (!Object.hasOwn(labels, t)) throw Error("Unknown product type.");
  return t as Product;
}
export type Asset = {
  id: string;
  secret: string;
  size: number;
  filename: string;
};
export type ProductFields = {
  product?: Product;
  codes?: string[];
  access?: string;
  stock?: number;
  unit?: number;
  upload?: File;
  asset?: Asset;
};
export const needsDetails = (type?: Product) =>
  type === "physical" || type === "service";
export const automatic = (type?: Product) => !!type && !needsDetails(type);
export const extensions =
  ".pdf,.txt,.jpg,.jpeg,.png,.webp,.gif,.zip,.mp3,.m4a,.wav,.flac,.mp4,.mov,.webm,.docx,.xlsx,.pptx,.csv,.epub,.psd,.fig,.json,.md";
export const maxFile = 100 * 1024 * 1024;
const chunk = 3_000_000;
const encoder = new TextEncoder();
export function checkFile(name: string, size: number) {
  if (!Number.isInteger(size) || size <= 0 || size > maxFile)
    throw Error("Choose a non-empty file up to 100 MB.");
  if (
    !name ||
    name.length > 180 ||
    /[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(name) ||
    !extensions.split(",").some((s) => name.toLowerCase().endsWith(s))
  )
    throw Error(
      "Unsupported filename. Use a document, image, audio, video or ZIP file.",
    );
}
export function safeLink(value: string) {
  if (!URL.canParse(value)) throw Error("Enter a valid HTTPS link.");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    value.length > 2000
  )
    throw Error("Enter an HTTPS link without login credentials.");
  return url.href;
}
export function validateProduct(o: Offer) {
  if (o.delivery === "File" && !o.upload && !o.file && !o.asset)
    throw Error("Attach the delivery file.");
  if (o.upload) checkFile(o.upload.name, o.upload.size);
  if (!o.product) return;
  if (o.product === "digital" && o.delivery !== "File")
    throw Error("Attach a download.");
  if (o.product === "license") {
    const list = o.codes || [];
    if (
      !list.length ||
      list.length > 100 ||
      list.some((v) => !v.trim() || v.length > 256) ||
      new Set(list).size !== list.length
    )
      throw Error(
        "Enter 1–100 unique keys, one per line, up to 256 characters each.",
      );
  }
  if (o.product === "access") safeLink(o.access || "");
  if (
    o.product === "physical" &&
    (!Number.isInteger(o.stock) || o.stock! < 1 || o.stock! > 1000000)
  )
    throw Error("Enter stock from 1 to 1,000,000.");
}
export async function termsFor(o: Offer, scope: string) {
  const slot =
    o.product === "license"
      ? "key:" + o.codes![0]
      : o.product === "physical"
        ? "stock:" + o.id + ":" + o.unit
        : null;
  return {
    mode: needsDetails(o.product)
      ? "details"
      : o.product === "donation"
        ? "tip"
        : "standard",
    slot: slot ? await digest(scope + ":" + slot) : undefined,
    asset: o.asset
      ? {
          id: o.asset.id,
          size: o.asset.size,
          proof: await digest("proof:" + o.asset.secret),
        }
      : undefined,
  };
}
const assetKey = (a: Asset) =>
  crypto.subtle.importKey("raw", bytes(a.secret), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
const scope = (a: Asset, i: number) =>
  encoder.encode(JSON.stringify(["file-v2", a.id, a.filename, a.size, i]));
const ref = (a: Asset, i: number) => "v2:" + a.id + ":" + i;
export async function stage(
  file: File,
  code: string,
  progress?: (s: string) => void,
) {
  checkFile(file.name, file.size);
  const a = {
    id: code,
    secret: base64(crypto.getRandomValues(new Uint8Array(32))),
    size: file.size,
    filename: file.name,
  };
  const key = await assetKey(a);
  for (let i = 0; i * chunk < file.size; i++) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await file.slice(i * chunk, (i + 1) * chunk).arrayBuffer();
    const enc = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: scope(a, i) },
      key,
      data,
    );
    const part = new Uint8Array(enc.byteLength + iv.length);
    part.set(iv);
    part.set(new Uint8Array(enc), 12);
    await encryptedFile(ref(a, i), part);
    progress?.(
      "Encrypting file · " +
        Math.min(100, Math.round((((i + 1) * chunk) / file.size) * 100)) +
        "%",
    );
  }
  return a;
}
async function part(code: string, token: string, index: number, data?: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch("./api/private/" + code, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: data ? "upload" : "download",
          index,
          data,
        }),
        cache: "no-store",
        referrerPolicy: "no-referrer",
        redirect: "error",
        signal: AbortSignal.timeout(45000),
      });
      if (response.ok) {
        const value = await response.json();
        if (value.index === index) return value.data as string;
      }
      if (response.status < 500 && response.status !== 429) break;
    } catch {}
    if (attempt === 2) break;
    await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
  }
  throw Error(
    "Could not transfer encrypted file. Check your connection and retry.",
  );
}
async function transfer(
  size: number,
  fn: (i: number) => Promise<void>,
  progress?: (percent: number) => void,
) {
  let next = 0,
    done = 0;
  const count = Math.ceil(size / chunk);
  async function worker() {
    while (next < count) {
      const i = next++;
      try {
        await fn(i);
        progress?.(Math.round((++done / count) * 100));
      } catch (e) {
        next = count;
        throw e;
      }
    }
  }
  const runs = await Promise.allSettled([worker(), worker(), worker()]);
  for (const run of runs) if (run.status === "rejected") throw run.reason;
}
export async function uploadAsset(
  a: Asset,
  owner: string,
  progress?: (v: number) => void,
  completed = 0,
) {
  await transfer(
    a.size,
    async (i) => {
      if (Math.floor(completed / 2 ** i) % 2 === 1) return;
      const data = await encryptedFile(ref(a, i));
      if (!data)
        throw Error(
          "Finish uploading from the device that created this product.",
        );
      await part(a.id, owner, i, base64(data));
    },
    progress,
  );
}
export async function downloadAsset(
  a: Asset,
  code: string,
  buyerKey: string,
  progress?: (v: number) => void,
) {
  checkFile(a.filename, a.size);
  const token = await digest("buyer:" + buyerKey);
  const key = await assetKey(a);
  const parts: Blob[] = [];
  await transfer(
    a.size,
    async (i) => {
      const raw = bytes(await part(code, token, i));
      const data = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: raw.slice(0, 12), additionalData: scope(a, i) },
        key,
        raw.slice(12),
      );
      if (data.byteLength !== Math.min(chunk, a.size - i * chunk))
        throw Error("Invalid file length.");
      parts[i] = new Blob([data]);
    },
    progress,
  );
  return new Blob(parts, { type: "application/octet-stream" });
}

// Each checkout has its own merchant-only inbox. The signed public key is
// shareable. Even someone else with the checkout link cannot read the address.
const ec = { name: "ECDH", namedCurve: "P-256" };
export async function inbox() {
  const pair = await crypto.subtle.generateKey(ec, true, ["deriveKey"]);
  return {
    pub: base64(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    ),
    priv: await crypto.subtle.exportKey("jwk", pair.privateKey),
  };
}
async function shared(priv: JsonWebKey, pub: string) {
  return crypto.subtle.deriveKey(
    {
      name: "ECDH",
      public: await crypto.subtle.importKey("raw", bytes(pub), ec, false, []),
    },
    await crypto.subtle.importKey("jwk", priv, ec, false, ["deriveKey"]),
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function packDetails(pub: string, code: string, value: string) {
  if (!value.trim() || value.length > 1600)
    throw Error("Add your delivery details.");
  const { pub: sender, priv } = await inbox();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(code) },
    await shared(priv, pub),
    encoder.encode(value),
  );
  const result = new Uint8Array(77 + encrypted.byteLength);
  result.set(bytes(sender));
  result.set(iv, 65);
  result.set(new Uint8Array(encrypted), 77);
  return base64(result);
}
export async function unpackDetails(
  priv: JsonWebKey,
  code: string,
  data: string,
) {
  const raw = bytes(data);
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: raw.slice(65, 77),
      additionalData: encoder.encode(code),
    },
    await shared(priv, base64(raw.slice(0, 65))),
    raw.slice(77),
  );
  return new TextDecoder().decode(plain);
}
