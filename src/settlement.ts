import {
  automatic,
  inbox,
  needsDetails,
  packDetails,
  productType,
  safeLink,
  stage,
  termsFor,
  unpackDetails,
  uploadAsset,
  validateProduct,
  type Asset,
} from "./products.ts";
import { verifyPublic } from "./publicPayment";
import { isAddress, zeroAddress } from "viem";
import { bscTransport } from "./bscRpc.mjs";
import { receiptsPrefix, merchantKey } from "./walletStorage.ts";
import {
  createPublicClient,
  formatUnits,
  parseAbi,
  parseEventLogs,
  parseUnits,
  toHex,
  type Hex,
} from "viem";
import { bsc } from "viem/chains";
import { readBook, restoreBook } from "./business";
import {
  type Attachment,
  readAsset,
  putAsset,
  archiveFile,
  restoreFile,
  sealArchive,
  openArchive,
} from "./orderStorage.ts";
import { vault } from "./checkChain.mjs";
import { id, hosted, type Offer } from "./model";
import {
  decodeRequest,
  encodeRequest,
  native,
  requestDeadline,
  share,
  type Account,
  type quoteInvoice,
} from "./pool";

export type Invoice = {
  store: string;
  offer: Offer;
  renewCode?: string;
  settle?: "USDT" | "ppUSDT";
  acceptPublic?: boolean;
};
export type Quote = Awaited<ReturnType<typeof quoteInvoice>>;
export type Snapshot = Awaited<ReturnType<Account["session"]["exportAccount"]>>;
type Request = ReturnType<typeof decodeRequest>;
export type Sale = {
  terms?: Awaited<ReturnType<typeof termsFor>>;
  inboxKey?: JsonWebKey;
  owner: string;
  createdAt: number;
  code: string;
  fragment: string;
  paymentId: string;
  invoice?: Invoice;
  backedUp?: boolean;
  attachment?: Attachment;
  originalFragment?: string;
  previousFragment?: string;
  superseded?: string[];
};
export type Status = {
  details?: string;
  suggested?: number;
  pending?: boolean;
  publicHash?: Hex;
  status:
    "Open" | "Reserved" | "Submitted" | "Verified" | "Delivered" | "Expired";
  digest: string;
  expiresAt: number;
  updatedAt: number;
  payload?: string;
  latest?: Checkout;
  fingerprint?: string;
  knownSeller?: boolean;
  identityChanged?: boolean;
  requested?: boolean;
  canceled?: boolean;
};
export type Checkout = ReturnType<typeof parseLink>;
export type FileItem = {
  filename: string;
  file: string;
  asset?: Asset;
  license?: string;
  access?: string;
  tracking?: string;
};
const utf = new TextEncoder();
const sha = async (s: string) =>
  toHex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf.encode(s))),
  ).slice(2);
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function base64(data: Uint8Array) {
  let result = "";
  for (let i = 0; i < data.length; i += 16384)
    result += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(result);
}
async function cipher(secret: string, scope: string) {
  const raw = await crypto.subtle.digest(
    "SHA-256",
    utf.encode(scope + ":" + secret),
  );
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
async function seal(key: string, scope: string, value: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await cipher(key, scope),
      utf.encode(JSON.stringify(value)),
    ),
  );
  const out = new Uint8Array(data.length + iv.length);
  out.set(iv);
  out.set(data, iv.length);
  return base64(out);
}
async function open<T>(key: string, scope: string, value: string): Promise<T> {
  const raw = bytes(value);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: raw.slice(0, 12) },
    await cipher(key, scope),
    raw.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}
const prefix = (a: Account) => receiptsPrefix(a.orderKey);
const identityKey = (a: Account) => merchantKey(a.orderKey);
// These scopes are part of the v1 ciphertext format, including offline
// backups. Keep them independent of the browser storage keys.
const receiptScope = (a: Account, code: string) =>
  "mintshade.receipts.v1:56:" + a.ownerAddress.toLowerCase() + ":" + code;
const identityScope = (a: Account) =>
  "mintshade.merchant.v1:56:" + a.ownerAddress.toLowerCase();
function sealedOrders(a: Account) {
  const start = prefix(a);
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(start))
    .map((k) => ({
      code: k.slice(start.length),
      encrypted: localStorage.getItem(k)!,
    }));
}
export async function saveSale(a: Account, sale: Sale) {
  const key = prefix(a) + sale.code;
  // Remove file bytes before persisting or updating any order metadata.
  if (sale.invoice?.offer.file) {
    const { file, ...offer } = sale.invoice.offer;
    sale.attachment = await putAsset(a.orderKey, file);
    sale.invoice = { ...sale.invoice, offer };
  }
  const encrypted = await seal(a.orderKey, receiptScope(a, sale.code), sale);
  try {
    localStorage.setItem(key, encrypted);
  } catch {
    throw Error(
      "Insufficient device storage. Save a complete backup before removing any data.",
    );
  }
}
export async function loadSales(a: Account): Promise<Sale[]> {
  return Promise.all(
    sealedOrders(a).map(async (row) => {
      const sale = await open<Sale>(
        a.orderKey,
        receiptScope(a, row.code),
        row.encrypted,
      );
      if (sale.invoice?.offer.file) await saveSale(a, sale); // migrate legacy data URLs
      return sale;
    }),
  );
}
type Manifest = {
  account: Parameters<Account["session"]["importAccountSealed"]>[0];
  orders: ReturnType<typeof sealedOrders>;
  files: Record<string, string>;
  identity?: string | null;
  book?: unknown;
  base?: string;
};
async function decodeBackup(
  a: Account,
  raw: string,
  password: string,
  baseRaw?: string,
) {
  const parsed = JSON.parse(raw);
  if (parsed.format !== "mintshade-2")
    throw Error(
      "Use Restore for legacy SDK backups. Verification requires a current Mintshade backup.",
    );
  const manifest: Manifest = await openArchive(a.orderKey, password, parsed);
  if (manifest.base) {
    if (!baseRaw || (await sha(baseRaw)) !== manifest.base)
      throw Error("Choose the matching full backup as the base file.");
    const base: Manifest = await openArchive(
      a.orderKey,
      password,
      JSON.parse(baseRaw),
    );
    if (base.base) throw Error("The base file must be a full backup.");
    manifest.files = { ...base.files, ...manifest.files };
  }
  if (!manifest.account || !Array.isArray(manifest.orders) || !manifest.files)
    throw Error("Incomplete backup.");
  const identity = manifest.identity
    ? await open<{ pk: string }>(
        a.orderKey,
        identityScope(a),
        manifest.identity,
      )
    : undefined;
  for (const row of manifest.orders) {
    const sale = await open<Sale>(
      a.orderKey,
      receiptScope(a, row.code),
      row.encrypted,
    );
    const current = parseLink(sale.fragment);
    if (
      sale.code !== row.code ||
      current.code !== sale.code ||
      !/^[a-f0-9]{32}$/.test(sale.code) ||
      current.request.paymentId !== sale.paymentId ||
      (current.signer && identity?.pk !== current.signer) ||
      (current.file && !sale.attachment && !sale.invoice?.offer.asset) ||
      (current.inbox && !sale.inboxKey)
    )
      throw Error("Inconsistent order backup.");
    await verifyInvoice(current);
    if (sale.originalFragment)
      assertSameTerms(parseLink(sale.originalFragment), current);
    if (sale.attachment) {
      const encoded = manifest.files[sale.attachment.ref];
      if (!encoded) throw Error("Attachment is absent from this backup.");
      await readAsset(a.orderKey, sale.attachment, encoded);
    }
  }
  return manifest;
}
export async function makeBackup(
  a: Account,
  password: string,
  baseRaw?: string,
) {
  if (password.length < 14)
    throw Error("Use a unique backup password of at least 14 characters.");
  const base = baseRaw ? await decodeBackup(a, baseRaw, password) : undefined;
  const files: Record<string, string> = {};
  const sales = await loadSales(a);
  const orders = sealedOrders(a);
  const snapshot = await a.session.exportAccount();
  const slots = new Set<string>(
    snapshot.paymentRequests?.map((request) => request.paymentId),
  );
  for (const sale of sales) {
    if (
      [sale.paymentId, ...(sale.superseded || [])].some((id) => !slots.has(id))
    )
      throw Error(
        "Request secrets are missing. Restore the complete merchant backup before sharing.",
      );
    const ref = sale.attachment?.ref;
    if (ref && !base?.files[ref]) files[ref] = await archiveFile(ref);
  }
  const manifest: Manifest = {
    account: await a.session.exportAccountSealed(password),
    orders,
    identity: localStorage.getItem(identityKey(a)),
    book: await readBook(a),
    files,
    base: baseRaw ? await sha(baseRaw) : undefined,
  };
  if (JSON.stringify(orders) !== JSON.stringify(sealedOrders(a)))
    throw Error("Orders changed during export. Retry backup.");
  return sealArchive(a.orderKey, password, manifest);
}
export async function verifyBackup(
  a: Account,
  raw: string,
  password: string,
  baseRaw?: string,
) {
  const data = await decodeBackup(a, raw, password, baseRaw);
  return {
    orders: data.orders.length,
    attachments: Object.keys(data.files).length,
    incremental: !!data.base,
  };
}
export async function restoreBackup(
  a: Account,
  raw: string,
  password: string,
  baseRaw?: string,
) {
  const data = JSON.parse(raw);
  const manifest: Manifest =
    data.format === "mintshade-2"
      ? await decodeBackup(a, raw, password, baseRaw)
      : data.format === "mintshade-1"
        ? { ...data, files: {} }
        : { account: data, orders: [], files: {} };
  for (const { code, encrypted } of manifest.orders) {
    const sale = await open<Sale>(a.orderKey, receiptScope(a, code), encrypted);
    if (sale.code !== code || !/^[a-f0-9]{32}$/.test(code))
      throw Error("Order does not match wallet.");
  }
  const current = await a.session.exportAccount();
  if (
    current.paymentRequests?.length ||
    current.notes.length ||
    sealedOrders(a).length ||
    localStorage.getItem(identityKey(a))
  )
    throw Error(
      "Restore on a fresh browser profile with the original wallet to avoid overwriting existing data.",
    );
  for (const [ref, encoded] of Object.entries(manifest.files))
    await restoreFile(ref, encoded);
  await a.session.importAccountSealed(manifest.account, password);
  if (manifest.identity)
    localStorage.setItem(identityKey(a), manifest.identity);
  for (const { code, encrypted } of manifest.orders)
    localStorage.setItem(prefix(a) + code, encrypted);
  if (manifest.book) await restoreBook(a, manifest.book);
}
const algorithm = { name: "ECDSA", namedCurve: "P-256" };
const signing = { name: "ECDSA", hash: "SHA-256" };
async function signInvoice(
  a: Account,
  encoded: string,
  params: URLSearchParams,
) {
  const key = identityKey(a);
  let saved = localStorage.getItem(key);
  if (!saved) {
    const pair = await crypto.subtle.generateKey(algorithm, true, [
      "sign",
      "verify",
    ]);
    const pk = base64(
      new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
    );
    saved = await seal(a.orderKey, identityScope(a), {
      pk,
      sk: await crypto.subtle.exportKey("jwk", pair.privateKey),
    });
    localStorage.setItem(key, saved);
  }
  const { pk, sk } = await open<{ pk: string; sk: JsonWebKey }>(
    a.orderKey,
    identityScope(a),
    saved,
  );
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    sk,
    algorithm,
    false,
    ["sign"],
  );
  params.set("merchant", pk);
  const body = encoded + "?" + params;
  const signed = await crypto.subtle.sign(
    signing,
    privateKey,
    utf.encode(body),
  );
  params.set("signature", base64(new Uint8Array(signed)));
  return encoded + "?" + params;
}
async function verifyInvoice(link: Checkout) {
  if (!link.signer && !link.signature) return;
  if (
    !link.signer ||
    !link.signature ||
    !link.fragment.endsWith(
      "&" + new URLSearchParams({ signature: link.signature }),
    )
  )
    throw Error("Invoice signature missing.");
  const publicKey = await crypto.subtle.importKey(
    "raw",
    bytes(link.signer),
    algorithm,
    false,
    ["verify"],
  );
  const body = link.fragment.slice(0, link.fragment.lastIndexOf("&signature="));
  if (
    !(await crypto.subtle.verify(
      signing,
      publicKey,
      bytes(link.signature),
      utf.encode(body),
    ))
  )
    throw Error("Invoice signature does not match.");
  return (await sha(link.signer)).slice(0, 32).toUpperCase();
}
export function parseLink(fragment: string) {
  const split = fragment.indexOf("?");
  if (split < 1 || fragment.length > 12000)
    throw Error("Invalid link. Request a fresh invoice.");
  const request = decodeRequest(fragment.slice(0, split), true);
  const p = new URLSearchParams(fragment.slice(split + 1));
  const product = productType(p.get("product"));
  const inbox = p.get("inbox");
  if (
    (product && (!p.get("signature") || !p.has("usdt"))) ||
    needsDetails(product) !== !!inbox ||
    (inbox && bytes(inbox).length !== 65)
  )
    throw Error("Invalid fulfillment terms.");
  const payTo = p.get("payTo");
  const settle = p.get("settle") ?? "ppUSDT";
  if (
    new Set(p.keys()).size !== Array.from(p.keys()).length ||
    !["USDT", "ppUSDT"].includes(settle) ||
    ((p.has("settle") || payTo !== null) &&
      (!p.get("signature") ||
        !p.get("merchant") ||
        request.tokenId !== share ||
        !/^\d{1,50}\.\d{2}$/.test(p.get("usdt") ?? "") ||
        Number(p.get("usdt")) <= 0)) ||
    (payTo !== null && (!isAddress(payTo) || payTo === zeroAddress))
  )
    throw Error("Invalid invoice payment options.");
  const code = p.get("id") || "",
    key = p.get("k") || "";
  if (!/^[a-f0-9]{32}$/.test(code) || !/^[a-f0-9]{64}$/.test(key))
    throw Error("Invalid order credentials.");
  return {
    fragment,
    request,
    currentFragment: fragment,
    product,
    inbox,
    payTo,
    settle: settle as "USDT" | "ppUSDT",
    signer: p.get("merchant"),
    signature: p.get("signature"),
    due: p.get("due"),
    code,
    key,
    deadline: requestDeadline(request),
    store: p.get("store") || "",
    title: p.get("item") || "Private payment",
    price: p.get("usdt"),
    block: p.get("block"),
    file: p.get("file") === "1",
    amount: formatUnits(BigInt(request.amount), 18),
    token: request.tokenId === native ? ("BNB" as const) : ("ppUSDT" as const),
  };
}
export function shareURL(s: Sale) {
  return (
    location.origin +
    location.pathname +
    "#pay/" +
    (s.originalFragment ?? s.fragment)
  );
}
type OrderInput = {
  title: string;
  amount: string;
  token: typeof native | typeof share;
  invoice?: Invoice;
  progress?: (s: string) => void;
  canceled?: Set<string>;
  quote?: Quote;
};
export async function issue(a: Account, input: OrderInput) {
  // Serialize SDK request generation and first-time signing key creation in
  // browsers that expose Web Locks. Server reservations remain authoritative.
  const create = () => issueOnce(a, input);
  return globalThis.navigator?.locks
    ? navigator.locks.request("mintshade.issuing", create)
    : create();
}
async function issueOnce(a: Account, input: OrderInput) {
  if (!hosted)
    throw Error("Use the hosted browser app for shared private orders.");
  await a.check();
  const { quote, amount, token, title } = input;
  let invoice = input.invoice;
  if (!/^\d+(\.\d{1,18})?$/.test(amount) || parseUnits(amount, 18) <= 0n)
    throw Error("Enter a positive amount.");
  if (
    invoice &&
    (!quote ||
      quote.shares !== amount ||
      token !== share ||
      quote.validUntil <= Date.now())
  )
    throw Error("Refresh the invoice quote.");
  const existing = invoice ? await loadSales(a) : [];
  if (
    invoice?.offer.kind === "invoice" &&
    invoice.offer.id &&
    !invoice.renewCode &&
    existing.some((s) => s.invoice?.offer.id === input.invoice!.offer.id)
  )
    throw Error(
      "This invoice already has an order. Refresh the existing quote under Orders.",
    );
  const previous = invoice?.renewCode
    ? existing.find((x) => x.code === input.invoice!.renewCode)
    : undefined;
  if (invoice?.renewCode && !previous)
    throw Error("Restore the original order backup.");
  const oldLink = previous ? parseLink(previous.fragment) : undefined;
  if (previous && oldLink) {
    if (
      !invoice ||
      (invoice.offer.price.toFixed(2) !== oldLink.price &&
        oldLink.product !== "donation") ||
      title.trim() !== oldLink.title ||
      invoice.store !== oldLink.store
    )
      throw Error(
        "Renewal must preserve the original seller, price and delivery.",
      );
    const priorSnapshot = await a.session.exportAccount();
    if (
      priorSnapshot.paymentRequests?.some(
        (x) =>
          [previous.paymentId, ...(previous.superseded || [])].includes(
            x.paymentId,
          ) && x.status === "FULFILLED",
      )
    )
      throw Error(
        "A payment is associated with this invoice. Verify before issuing any replacement.",
      );
    if (previous.backedUp) {
      const state = await service(oldLink, "read", { sale: previous });
      if (
        oldLink.product === "donation" &&
        invoice.offer.price.toFixed(2) !== oldLink.price &&
        invoice.offer.price !== state.suggested
      )
        throw Error(
          "Review the donor’s latest amount before issuing this quote.",
        );
      if (state.status !== "Expired" || state.canceled)
        throw Error("Only expired quotes can be renewed.");
    } else if (oldLink.deadline > Date.now())
      throw Error("Review the open request first.");
  }
  const code = previous?.code ?? id();
  if (previous?.invoice && invoice)
    invoice = {
      ...previous.invoice,
      offer: { ...previous.invoice.offer, price: invoice.offer.price },
    };
  if (invoice && !previous) {
    const o = { ...invoice.offer };
    validateProduct(o);
    const others = existing
      .filter((s) => !input.canceled?.has(s.code))
      .map((s) => s.invoice?.offer)
      .filter((x): x is Offer => !!x);
    if (o.product === "license") {
      const used = new Set(
        others.filter((x) => x.product === "license").map((x) => x.codes?.[0]),
      );
      o.codes = o.codes!.filter((v) => !used.has(v));
      if (!o.codes.length)
        throw Error("No unused keys. Add a new license key.");
    }
    if (o.product === "physical") {
      const units = new Set(
        others.filter((x) => x.id === o.id).map((x) => x.unit),
      );
      o.unit = 1;
      while (units.has(o.unit)) o.unit++;
      if (o.unit > o.stock!)
        throw Error("Out of stock. Increase your total inventory to restock.");
    }
    if (o.asset && !o.upload) {
      const source = existing.find((s) => s.code === o.asset!.id);
      if (
        !source?.backedUp ||
        (await service(parseLink(source.fragment), "read", { sale: source }))
          .pending
      )
        throw Error(
          "Back up and share the original order first, or attach the file again.",
        );
    }
    if (o.upload) {
      o.asset = await stage(o.upload, code, input.progress);
      delete o.upload;
    }
    invoice = { ...invoice, offer: o };
  }
  if (quote && quote.validUntil <= Date.now())
    throw Error("Refresh the invoice quote.");
  const box =
    !previous && needsDetails(invoice?.offer.product)
      ? await inbox()
      : undefined;
  const r = await a.session.generatePaymentRequest({
    tokenId: token,
    amount: toHex(parseUnits(amount, 18)),
    slots: 1,
  });
  const until = Math.min(requestDeadline(r), quote?.validUntil ?? Infinity);
  const p = new URLSearchParams({ id: code, k: oldLink?.key ?? id() + id() });
  if (title.trim()) p.set("item", title.trim());
  if (invoice && quote) {
    p.set("store", invoice.store);
    p.set("usdt", invoice.offer.price.toFixed(2));
    p.set("block", quote.block);
    p.set("settle", oldLink?.settle ?? invoice.settle ?? "ppUSDT");
    if (oldLink ? oldLink.payTo : invoice.acceptPublic)
      p.set("payTo", a.ownerAddress);
    const due = oldLink ? oldLink.due : invoice.offer.due;
    if (due) p.set("due", due);
    if (invoice.offer.product) p.set("product", invoice.offer.product);
    if (box || oldLink?.inbox) p.set("inbox", box?.pub || oldLink!.inbox!);
    if (invoice.offer.file || invoice.offer.asset || previous?.attachment)
      p.set("file", "1");
  }
  const encoded = encodeRequest({ ...r, expiresAt: toHex(until) });
  const fragment = invoice
    ? await signInvoice(a, encoded, p)
    : encoded + "?" + p;
  const sale: Sale = {
    owner: previous?.owner ?? id() + id(),
    createdAt: previous?.createdAt ?? Date.now(),
    code,
    fragment,
    paymentId: r.paymentId,
    terms:
      previous?.terms ??
      (invoice && (invoice.offer.product || invoice.offer.asset)
        ? await termsFor(invoice.offer, a.orderKey)
        : undefined),
    invoice,
    inboxKey: previous?.inboxKey ?? box?.priv,
    attachment: previous?.attachment,
    originalFragment:
      previous?.originalFragment ??
      (previous?.backedUp ? previous.fragment : undefined),
    previousFragment: previous?.backedUp
      ? previous.fragment
      : previous?.previousFragment,
    superseded: previous
      ? [...(previous.superseded ?? []), previous.paymentId]
      : undefined,
  };
  const link = parseLink(fragment);
  if (oldLink) assertSameTerms(oldLink, link);
  // Keep the returned object identical to the encrypted JSON representation.
  for (const field of Object.keys(sale) as (keyof Sale)[])
    if (sale[field] === undefined) delete sale[field];
  await saveSale(a, sale);
  return sale;
}
function assertSameTerms(old: Checkout, next: Checkout) {
  if (
    old.code !== next.code ||
    old.key !== next.key ||
    (old.price !== next.price && old.product !== "donation") ||
    old.product !== next.product ||
    old.inbox !== next.inbox ||
    old.settle !== next.settle ||
    old.payTo !== next.payTo ||
    old.title !== next.title ||
    old.store !== next.store ||
    old.file !== next.file ||
    old.due !== next.due ||
    old.token !== next.token ||
    (old.signer && old.signer !== next.signer)
  )
    throw Error(
      "Renewal must preserve the original seller, price and delivery.",
    );
}
type Attempt = {
  publicPayment?: boolean;
  attempt: string;
  hash?: string;
  paymentId: string;
  at: number;
};
const attemptKey = (link: Checkout) => "mintshade.attempt.v1:" + link.code;
async function saveAttempt(link: Checkout, a: Attempt) {
  localStorage.setItem(
    attemptKey(link),
    await seal(link.key, attemptKey(link), a),
  );
}
export async function readAttempt(link: Checkout) {
  const raw = localStorage.getItem(attemptKey(link));
  if (!raw) return;
  const value = await open<Attempt>(link.key, attemptKey(link), raw);
  return value.paymentId === link.request.paymentId ? value : undefined;
}
export async function rememberSubmission(link: Checkout, hash: string) {
  const attempt = await readAttempt(link);
  if (!attempt)
    throw Error("Order reservation missing. Sync with the merchant.");
  await saveAttempt(link, { ...attempt, hash });
}
const pinKey = async (store: string) =>
  "mintshade.seller.v1:" +
  (await sha(store.trim().normalize("NFKC").toLowerCase()));
export async function pinSeller(link: Checkout, fingerprint?: string) {
  const key = await pinKey(link.store);
  if (fingerprint) {
    if (
      !link.store ||
      fingerprint !== (await verifyInvoice(parseLink(link.currentFragment)))
    )
      throw Error("Seller signature mismatch.");
    localStorage.setItem(key, fingerprint);
  } else localStorage.removeItem(key);
}
export function redactedReceipt(link: Checkout, state: Status) {
  if (state.status !== "Verified" && state.status !== "Delivered")
    throw Error("Await verification.");
  return [
    "Mintshade • Merchant confirmation",
    "Reference " + link.code.slice(0, 8).toUpperCase(),
    "BNB Smart Chain (56)",
    state.status +
      " • " +
      new Date(state.updatedAt).toISOString().slice(0, 10) +
      " UTC",
    "Informational summary only.",
  ].join("\n");
}
type Action =
  | "create"
  | "read"
  | "suggest"
  | "refresh"
  | "reserve"
  | "submit"
  | "verify"
  | "deliver"
  | "cancel";
export async function service(
  link: Checkout,
  action: Action,
  opts: {
    details?: string;
    suggestion?: number;
    progress?: (p: number) => void;
    publicPayment?: boolean;
    publicHash?: string;
    sale?: Sale;
    attempt?: string;
    payload?: string;
  } = {},
): Promise<Status> {
  if (!hosted) throw Error("Open this link in a secure web browser.");
  const fragment = link.currentFragment;
  const digest = await sha(fragment);
  const buyer = await sha("buyer:" + link.key);
  const sale = opts.sale;
  const pinned =
    !sale && link.store ? localStorage.getItem(await pinKey(link.store)) : null;
  if (
    pinned &&
    action === "reserve" &&
    pinned !== (await verifyInvoice(parseLink(fragment)))
  )
    throw Error("Seller identity changed. Verify the seller before paying.");
  const auth = sale?.owner || buyer;
  const renewal =
    action === "create" && sale?.originalFragment && sale.previousFragment;
  const body = {
    action: renewal ? "renew" : action,
    attempt: opts.attempt,
    payload: opts.payload,
    terms: action === "create" && !renewal ? sale?.terms : undefined,
    details:
      action === "reserve" && link.inbox
        ? await packDetails(link.inbox, link.code, opts.details || "")
        : action === "suggest"
          ? await seal(link.key, "suggest:" + digest, opts.suggestion)
          : undefined,
    payment: opts.publicHash
      ? await seal(link.key, "payment:" + digest, opts.publicHash)
      : undefined,
    ifDigest: renewal ? await sha(renewal) : digest,
    ...(action === "create"
      ? { digest, buyerHash: await sha(buyer), expiresAt: link.deadline }
      : {}),
    ...(renewal
      ? {
          rootDigest: await sha(sale!.originalFragment!),
          quote: await seal(link.key, "quote:" + link.code, fragment),
        }
      : {}),
  };
  if (action === "reserve") {
    // Refuse to lock the order if the attempt and eventual result cannot
    // be committed locally. Never overwrite an existing accepted attempt.
    const probe = attemptKey(link) + ":probe";
    try {
      localStorage.setItem(probe, "0".repeat(640));
      localStorage.removeItem?.(probe);
    } catch {
      throw Error(
        "Device storage unavailable. Free space before reserving payment.",
      );
    }
  }
  const response = await fetch("./api/private/" + link.code, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + auth,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
  });
  if (!response.headers.get("Content-Type")?.includes("application/json"))
    throw Error("Private order service unavailable.");
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Order status unavailable.");
  const { quote, rootDigest, payment, publicHash: _ignored, ...state } = data;
  let active = parseLink(fragment);
  if (state.digest !== digest) {
    if (sale || action !== "read" || !quote || rootDigest !== digest)
      throw Error(
        "Invoice differs from the issued link. Ask the seller to resend it.",
      );
    const replacement = await open<string>(
      link.key,
      "quote:" + link.code,
      quote,
    );
    active = parseLink(replacement);
    assertSameTerms(link, active);
    if ((await sha(replacement)) !== state.digest)
      throw Error("Stale or inconsistent replacement.");
  }
  if (state.expiresAt !== active.deadline)
    throw Error("Invoice deadline mismatch.");
  state.fingerprint = await verifyInvoice(active);
  if (state.pending && action === "create" && sale?.invoice?.offer.asset) {
    const asset = sale.invoice.offer.asset;
    if (state.status !== "Open")
      throw Error("Refresh this order before uploading.");
    if (asset.id !== sale.code)
      throw Error("Finish the original upload before sharing.");
    await uploadAsset(asset, sale.owner, opts.progress, state.completed);
    return service(link, "read", { sale });
  }
  if (state.details && sale) {
    const data = state.details;
    delete state.details;
    try {
      if (sale.inboxKey)
        state.details = await unpackDetails(sale.inboxKey, link.code, data);
      if (link.product === "donation") {
        const amount = await open<number>(link.key, "suggest:" + digest, data);
        if (
          Number.isFinite(amount) &&
          amount >= 0.01 &&
          amount <= 10000000 &&
          Number(amount.toFixed(2)) === amount
        )
          state.suggested = amount;
      }
    } catch {
      if (sale.inboxKey)
        state.details = "Unable to read details. Contact your buyer.";
    }
  }
  if (payment) {
    if (!active.payTo)
      throw Error("Standard payments disabled for this invoice.");
    state.publicHash = await open<string>(
      link.key,
      "payment:" + state.digest,
      payment,
    );
    if (!/^0x[0-9a-f]{64}$/i.test(state.publicHash))
      throw Error("Invalid payment reference.");
  }
  if (pinned) {
    state.knownSeller = pinned === state.fingerprint;
    state.identityChanged = !state.knownSeller;
  }
  state.latest = { ...active, fragment: link.fragment };
  if (action === "reserve" && state.status === "Reserved" && opts.attempt)
    await saveAttempt(link, {
      attempt: opts.attempt,
      publicPayment: opts.publicPayment,
      paymentId: link.request.paymentId,
      at: Date.now(),
    });
  return state;
}
const events = parseAbi([
  "event Transacted(uint256[] outputCommitments,uint256[] nullifierHashes,address indexed asset,uint256 withdrawnValue,address indexed caller)",
  "event Note(bytes32 indexed hint,bytes data)",
]);
const chain = createPublicClient({
  chain: bsc,
  transport: bscTransport(import.meta.env.VITE_BSC_RPC),
});
const equal = (x: string, y: string) => BigInt(x) === BigInt(y);
// A checkout uses exactly one input note, one request slot and one recipient output.
// Never release an order from an assertion by the buyer or a public hint alone.
export function matchNote(snap: Snapshot, r: Request, owner: string) {
  const record = snap.paymentRequests?.find((x) => x.paymentId === r.paymentId);
  if (!record || record.status !== "FULFILLED") return;
  const commits = record.fulfilledByCommitments;
  if (
    !equal(record.amount, r.amount) ||
    !equal(record.tokenId, r.tokenId) ||
    !equal(record.tag, r.tag) ||
    !equal(record.paymentPubKey, r.paymentPubKey) ||
    commits.length !== 1 ||
    r.noteAddressHashes.length !== 1 ||
    record.noteAddressHashes.length !== 1 ||
    !equal(record.noteAddressHashes[0], r.noteAddressHashes[0])
  )
    throw Error("Inconsistent payment request. Review before delivery.");
  const matches = snap.notes.filter((n) => equal(commits[0], n.commitment));
  const n = matches[0];
  if (
    matches.length !== 1 ||
    !n.isOwned ||
    !equal(n.ownerAddress, owner) ||
    !equal(n.noteAddressHash, r.noteAddressHashes[0]) ||
    !equal(n.tokenId, r.tokenId) ||
    !equal(n.value, r.amount) ||
    !n.txHash ||
    snap.paymentRequests?.some(
      (x) =>
        x.paymentId !== r.paymentId &&
        x.fulfilledByCommitments.some((c) => equal(c, n.commitment)),
    )
  )
    throw Error(
      "Payment ownership, amount or asset mismatch. Delivery is paused.",
    );
  if (!["ACTIVE", "SPENT", "EXITED"].includes(n.status))
    throw Error("Detected · " + n.status + ". Sync again after screening.");
  return n;
}
async function verifyChain(n: Snapshot["notes"][number], r: Request) {
  if ((await chain.getChainId()) !== 56) throw Error("Unexpected network.");
  const hash = n.txHash as Hex;
  const receipt = await chain.getTransactionReceipt({ hash });
  const logs = parseEventLogs({
    abi: events,
    logs: receipt.logs.filter(
      (l) => l.address.toLowerCase() === vault.toLowerCase() && !l.removed,
    ),
  });
  const tag = logs.some(
    (l) => l.eventName === "Note" && equal(l.args.hint, r.tag),
  );
  const output = logs.some(
    (l) =>
      l.eventName === "Transacted" &&
      l.args.outputCommitments.includes(BigInt(n.commitment)),
  );
  if (
    !tag ||
    !output ||
    receipt.status !== "success" ||
    receipt.transactionHash.toLowerCase() !== hash.toLowerCase()
  )
    throw Error(
      "The BNB Chain receipt does not confirm the matching pool payment.",
    );
  const head = await chain.getBlockNumber({ cacheTime: 0 });
  if (head < receipt.blockNumber + 2n)
    throw Error("Waiting for three block confirmations. Sync again shortly.");
  const block = await chain.getBlock({ blockNumber: receipt.blockNumber });
  if (block.hash !== receipt.blockHash)
    throw Error("Block changed. Sync again to check settlement.");
}
export async function reconcileOrder(
  a: Account,
  sale: Sale,
  snapshot: Snapshot,
  manual = false,
  onRead?: (state: Status) => void,
  tracking?: string,
) {
  const link = parseLink(sale.fragment);
  let state = await service(link, "read", { sale });
  onRead?.(state);
  if (state.status === "Delivered") return state;
  if (
    snapshot.paymentRequests?.some(
      (record) =>
        sale.superseded?.includes(record.paymentId) &&
        record.status === "FULFILLED",
    )
  )
    throw Error(
      "A superseded quote received a payment. Review before delivering or requesting another transfer.",
    );
  if (state.publicHash) {
    await verifyPublic(link, state.publicHash, a.ownerAddress);
  } else {
    const note = matchNote(snapshot, link.request, a.ownerAddress);
    if (!note) return state;
    if (state.status === "Expired")
      throw Error(
        "A payment was detected on a closed invoice. Check the buyer and any replacement order before delivering outside the app.",
      );
    await verifyChain(note, link.request);
  }
  if (state.status !== "Verified")
    state = await service(link, "verify", { sale });
  const offer = sale.invoice?.offer;
  const file = sale.attachment
    ? await readAsset(a.orderKey, sale.attachment)
    : offer?.file;
  if (link.file && !file && !offer?.asset)
    throw Error("Restore the encrypted attachment to complete delivery.");
  if (file || offer?.asset || automatic(link.product) || manual) {
    const delivery = offer?.asset
      ? { asset: offer.asset }
      : link.product === "license"
        ? { license: offer?.codes?.[0] }
        : link.product === "access"
          ? { access: safeLink(offer?.access || "") }
          : link.product === "physical"
            ? { tracking: tracking?.trim().slice(0, 160) || "Dispatched" }
            : null;
    if (link.product === "license" && !delivery?.license)
      throw Error("Restore the original license key.");
    const payload = delivery
      ? await seal(link.key, "delivery:" + sale.code, delivery)
      : file
        ? await seal(link.key, "delivery:" + sale.code, {
            filename: offer?.filename,
            file,
          })
        : undefined;
    try {
      state = await service(link, "deliver", { sale, payload });
    } catch (e) {
      // A second merchant tab or a lost response can race an immutable delivery.
      const latest = await service(link, "read", { sale });
      if (latest.status !== "Delivered") throw e;
      state = latest;
    }
  }
  return state;
}
export async function getFile(link: Checkout, status: Status) {
  if (status.status !== "Delivered" || !status.payload)
    throw Error("File is not ready.");
  const result = await open<FileItem>(
    link.key,
    "delivery:" + link.code,
    status.payload,
  );
  if (result.asset && link.file)
    return { ...result, filename: result.asset.filename };
  if (link.product === "access" && result.access)
    return { ...result, access: safeLink(result.access) };
  if (link.product === "license" && result.license) return result;
  if (link.product === "physical" && result.tracking) return result;
  if (
    !/^data:(image\/(png|webp|jpeg)|application\/pdf|text\/plain|application\/octet-stream);base64,[A-Za-z0-9+/]*={0,2}$/.test(
      result.file,
    )
  )
    throw Error("Unsupported file type.");
  return result;
}
