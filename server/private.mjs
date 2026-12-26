import { createHash, timingSafeEqual } from "node:crypto";

import { resolve } from "node:path";
import { storage } from "./database.mjs";

const maxBytes = 3 * 1024 * 1024;
const base64Limit = 4 * Math.ceil(maxBytes / 3);
const maxRequest = base64Limit + 1024;
const hash = (value) => createHash("sha256").update(value).digest("hex");
const same = (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b));
const isHash = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);

import {
  RequestError,
  setup,
  fulfillment,
  partRequest,
} from "./fulfillment.mjs";
function deny() {
  throw new RequestError("Order access denied.", 403);
}
function conflict(message = "Order state changed. Check its status.") {
  throw new RequestError(message, 409);
}

async function readBody(req) {
  if (
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new RequestError("JSON required.", 415);
  if (Number(req.headers["content-length"]) > maxRequest)
    throw new RequestError("Request too large.", 413);
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    if ((length += chunk.length) > maxRequest) {
      req.resume();
      throw new RequestError("Request too large.", 413);
    }
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof body?.action === "string") return body;
  } catch {}
  throw new RequestError("Invalid order request.");
}

// The browser encrypts the delivery. The server only checks the envelope format.
// Existing deliveries are pure base64. A tagged pair preserves both opaque
// envelopes in the same atomic order update, including on database upgrades.
function unpack(value) {
  if (!value?.startsWith("p1:")) return { payload: value };
  const [, payment, file] = value.split(":");
  return { payment, payload: file || null };
}
function envelope(payload) {
  if (payload === undefined) return null;
  if (typeof payload !== "string")
    throw new RequestError("Invalid encrypted delivery.");
  if (payload.length > base64Limit)
    throw new RequestError("Encrypted delivery exceeds 3 MiB.", 413);
  const bytes = Buffer.from(payload, "base64");
  if (bytes.length < 28 || bytes.toString("base64") !== payload)
    throw new RequestError("Expected a base64 delivery with an IV and tag.");
  return payload;
}

// Only the owner's client can verify settlement. A buyer's submission is a hint.
function transition(order, body, owner, meta, now) {
  // The long-lived order key and URL identify this invoice. Each replacement
  // amount has its own short-lived SDK request. A stale tab must fail closed.
  if (
    body.action !== "read" &&
    body.action !== "renew" &&
    (body.ifDigest !== undefined || meta.quote) &&
    body.ifDigest !== order.digest
  )
    conflict(
      "The quote changed. Reopen the original invoice before continuing.",
    );
  if (body.action === "refresh") {
    if (owner) deny();
    if (meta.canceled || order.status !== "Expired")
      conflict("Only expired quotes can be refreshed.");
    meta.requested = 1;
    return;
  }
  if (body.action === "renew") {
    if (!owner) deny();
    if (
      meta.canceled ||
      meta.rootDigest !== body.rootDigest ||
      order.buyerHash !== body.buyerHash
    )
      conflict("Invoice credentials changed.");
    if (order.digest === body.digest && order.expiresAt === body.expiresAt)
      return;
    if (
      order.status !== "Expired" ||
      order.attemptHash ||
      order.digest !== body.ifDigest ||
      body.digest === meta.rootDigest
    )
      conflict("This invoice cannot be renewed.");
    if (
      !isHash(body.digest) ||
      !Number.isSafeInteger(body.expiresAt) ||
      body.expiresAt <= now ||
      typeof body.quote !== "string" ||
      body.quote.length > 24000
    )
      throw new RequestError("Invalid replacement quote.");
    meta.quote = envelope(body.quote);
    meta.requested = 0;
    order.digest = body.digest;
    order.expiresAt = body.expiresAt;
    order.status = "Open";
    return;
  }
  const { action, attempt } = body;
  if (action === "read") return;
  if (action === "reserve" || action === "submit") {
    if (owner) deny();
    if (typeof attempt !== "string" || !/^[a-f0-9]{32}$/.test(attempt))
      throw new RequestError("Invalid attempt.");
    const attemptHash = hash(attempt);
    if (action === "reserve" && order.status === "Open") {
      order.attemptHash = attemptHash;
      order.status = "Reserved";
      return;
    }
    if (!order.attemptHash || !same(order.attemptHash, attemptHash))
      conflict("This invoice is unavailable. Check its status before paying.");
    if (action === "submit" && order.status === "Reserved") {
      if (body.payment !== undefined) {
        if (typeof body.payment !== "string" || body.payment.length > 512)
          throw new RequestError("Invalid payment envelope.");
        order.payload = "p1:" + envelope(body.payment) + ":";
      }
      order.status = "Submitted";
    }
    return;
  }
  if (!owner) deny();
  switch (action) {
    case "create":
      if (
        order.buyerHash !== body.buyerHash ||
        order.digest !== body.digest ||
        order.expiresAt !== body.expiresAt
      )
        conflict("Invoice details cannot change after creation.");
      return;
    case "cancel":
      if (
        order.status !== "Open" &&
        !(order.status === "Expired" && !order.attemptHash && !meta.canceled)
      )
        conflict();
      order.status = "Expired";
      meta.canceled = 1;
      meta.requested = 0;
      return;
    case "verify":
      if (order.status === "Expired")
        conflict("Closed invoice. Review any late payment manually.");
      if (order.status !== "Delivered") order.status = "Verified";
      return;
    case "deliver": {
      if (!["Verified", "Delivered"].includes(order.status)) conflict();
      const payload = envelope(body.payload);
      const previous = unpack(order.payload);
      if (order.status === "Delivered" && payload !== previous.payload)
        conflict("This delivery is final.");
      order.payload = previous.payment
        ? "p1:" + previous.payment + ":" + (payload ?? "")
        : payload;
      order.status = "Delivered";
      return;
    }
    default:
      throw new RequestError("Unknown order action.");
  }
}

export function privateOrders(folder = resolve(".local")) {
  const storeDb = storage(
    folder,
    "private.db",
    `
    CREATE TABLE IF NOT EXISTS fulfillment (
 id text PRIMARY KEY REFERENCES private_orders(id),
 slot text UNIQUE, mode text NOT NULL, details text,
 asset text, proof text, size integer, completed bigint NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS fulfillment_asset ON fulfillment(asset);
    CREATE TABLE IF NOT EXISTS private_orders (
      id TEXT PRIMARY KEY,
      ownerHash TEXT NOT NULL,
      buyerHash TEXT NOT NULL,
      digest TEXT NOT NULL,
      expiresAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('Open','Reserved','Submitted','Verified','Delivered','Expired')),
      attemptHash TEXT,
      payload TEXT
    );
    CREATE TABLE IF NOT EXISTS private_quotes(
      id TEXT PRIMARY KEY, rootDigest TEXT NOT NULL, quote TEXT, requested INTEGER NOT NULL DEFAULT 0, canceled INTEGER NOT NULL DEFAULT 0
    )
  `,
  );
  async function apply(id, tokenHash, body) {
    if (["upload", "download"].includes(body.action))
      return partRequest(storeDb, folder, id, tokenHash, body);
    return storeDb.transaction("invoice:" + id, async (db) => {
      const metadata = db.prepare(
        'SELECT rootDigest AS "rootDigest",quote,requested,canceled FROM private_quotes WHERE id=?',
      );
      const saveMeta = db.prepare(
        "INSERT INTO private_quotes VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET rootDigest=excluded.rootDigest,quote=excluded.quote,requested=excluded.requested,canceled=excluded.canceled",
      );
      const lookup = db.prepare(
        'SELECT id,ownerHash AS "ownerHash",buyerHash AS "buyerHash",digest,expiresAt AS "expiresAt",updatedAt AS "updatedAt",status,attemptHash AS "attemptHash",payload FROM private_orders WHERE id = ?',
      );
      const insert = db.prepare(`INSERT INTO private_orders
      (id, ownerHash, buyerHash, digest, expiresAt, updatedAt, status)
      VALUES (?, ?, ?, ?, ?, ?, 'Open')`);
      const update =
        db.prepare(`UPDATE private_orders SET status = ?, updatedAt = ?,
      attemptHash = ?, payload = ?, digest = ?, expiresAt = ? WHERE id = ?`);

      const now = Date.now();
      let row = await lookup.get(id);
      if (!row) {
        if (body.action !== "create") deny();
        const { buyerHash, digest, expiresAt } = body;
        if (
          !isHash(buyerHash) ||
          same(buyerHash, tokenHash) ||
          !isHash(digest) ||
          !Number.isSafeInteger(expiresAt) ||
          expiresAt <= now
        )
          throw new RequestError(
            "Invalid invoice credentials, digest or expiry.",
          );
        await insert.run(id, tokenHash, buyerHash, digest, expiresAt, now);
        row = await lookup.get(id);
        if (body.terms?.asset && typeof folder !== "string")
          await db
            .prepare(
              "SELECT pg_advisory_xact_lock(hashtextextended('asset-allocation',0))",
            )
            .get();
        await setup(db, id, body.terms);
      }
      const owner = same(tokenHash, row.ownerHash);
      if (!owner && !same(tokenHash, row.buyerHash)) deny();
      const previous = row.status;
      // Once reserved, a late submission may still settle. Never hand the
      // invoice to a second attempt merely because the original quote expired.
      if (previous === "Open" && now >= row.expiresAt) row.status = "Expired";
      const meta = (await metadata.get(id)) || {
        rootDigest: row.digest,
        quote: null,
        requested: 0,
        canceled: 0,
      };
      const prevMeta = JSON.stringify(meta);
      const extras = await fulfillment(
        db,
        row,
        body,
        owner,
        meta,
        now,
        envelope,
      );
      if (body.action !== "suggest") transition(row, body, owner, meta, now);
      const metaChanged = prevMeta !== JSON.stringify(meta);
      if (metaChanged)
        await saveMeta.run(
          id,
          meta.rootDigest,
          meta.quote,
          meta.requested,
          meta.canceled,
        );
      if (row.status !== previous || metaChanged) {
        row.updatedAt = now;
        await update.run(
          row.status,
          now,
          row.attemptHash,
          row.payload,
          row.digest,
          row.expiresAt,
          id,
        );
      }

      const { status, digest, expiresAt, updatedAt } = row;
      const { payment, payload } = unpack(row.payload);
      return {
        ...extras,
        status,
        digest,
        expiresAt,
        updatedAt,
        ...(payload ? { payload } : {}),
        ...(payment ? { payment } : {}),
        ...(meta.quote
          ? { quote: meta.quote, rootDigest: meta.rootDigest }
          : {}),
        ...(meta.canceled ? { canceled: true } : {}),
        ...(meta.requested ? { requested: true } : {}),
      };
    });
  }

  async function handle(req, res) {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      const id = /^\/([a-f0-9]{32})$/.exec(req.url)?.[1];
      if (!id) throw new RequestError("Invalid order link.", 404);
      if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        throw new RequestError("POST required.", 405);
      }
      const token = /^Bearer ([a-f0-9]{64})$/.exec(
        req.headers.authorization,
      )?.[1];
      if (!token) deny();
      const body = await readBody(req);
      res.end(JSON.stringify(await apply(id, hash(token), body)));
    } catch (error) {
      const invalid = error instanceof RequestError;
      res.statusCode = invalid ? error.status : 500;
      res.end(
        JSON.stringify({
          error: invalid ? error.message : "Order service unavailable.",
        }),
      );
    }
  }
  handle.close = () => typeof folder === "string" && storeDb.close();
  return handle;
}
