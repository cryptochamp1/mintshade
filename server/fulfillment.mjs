import { get, put } from "@vercel/blob";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const chunk = 3_000_000,
  limit = 100 * 1024 * 1024;
const hash = (v) => createHash("sha256").update(v).digest("hex");
const hex = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const mask = (size) => 2 ** Math.ceil(size / chunk) - 1;
export class RequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function requireThat(
  condition,
  message = "Invalid product terms.",
  status = 400,
) {
  if (!condition) throw new RequestError(message, status);
}
const deny = (ok) => requireThat(ok, "Order access denied.", 403);
const find = (db, id) =>
  db.prepare("SELECT * FROM fulfillment WHERE id=?").get(id);

// The server never gets the decryption key. Stock claims are opaque, merchant-
// scoped digests. A unique constraint arbitrates publication across devices.
export async function setup(db, id, terms) {
  if (terms === undefined) return;
  const { slot, mode, asset } = terms || {};
  requireThat(
    ["standard", "details", "tip"].includes(mode) &&
      (slot === undefined || hex(slot)),
  );
  if (asset) {
    requireThat(
      typeof asset.id === "string" &&
        /^[a-f0-9]{32}$/.test(asset.id) &&
        hex(asset.proof) &&
        Number.isInteger(asset.size) &&
        asset.size > 0 &&
        asset.size <= limit,
    );
    if (asset.id !== id) {
      const src = await find(db, asset.id);
      deny(
        src &&
          src.id === src.asset &&
          src.proof === asset.proof &&
          src.size === asset.size &&
          src.completed === mask(src.size),
      );
    } else {
      // Uploads are serialized by the allocation lock on order creation.
      const { used } = await db
        .prepare(
          "SELECT COALESCE(SUM(size),0) AS used FROM fulfillment WHERE asset=id",
        )
        .get();
      requireThat(
        used + asset.size <= Number(process.env.STORE_BYTE_BUDGET || 850000000),
        "File storage is full. Contact the store operator.",
        507,
      );
    }
  }
  const result = await db
    .prepare(
      "INSERT INTO fulfillment(id,slot,mode,asset,proof,size) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    )
    .run(
      id,
      slot ?? null,
      mode,
      asset?.id ?? null,
      asset?.proof ?? null,
      asset?.size ?? null,
    );
  requireThat(
    result.changes === 1,
    "This unit or license is already reserved. Sync your orders and choose another.",
    409,
  );
}
export async function fulfillment(db, row, body, owner, meta, now, envelope) {
  const item = await find(db, row.id);
  const action = body.action;
  if (action === "suggest") {
    deny(!owner && item?.mode === "tip");
    requireThat(
      row.status === "Open" && !meta.canceled && body.ifDigest === row.digest,
      "This quote has changed.",
      409,
    );
    requireThat(typeof body.details === "string" && body.details.length <= 512);
    await db
      .prepare("UPDATE fulfillment SET details=? WHERE id=?")
      .run(envelope(body.details), row.id);
    meta.requested = 1;
    row.status = "Expired";
    return {};
  }
  if (!item) return {};
  if (
    action === "reserve" &&
    !owner &&
    row.status === "Open" &&
    item.mode === "details"
  ) {
    requireThat(
      typeof body.details === "string" && body.details.length <= 12000,
      "Enter fulfillment details.",
    );
    await db
      .prepare("UPDATE fulfillment SET details=? WHERE id=?")
      .run(envelope(body.details), row.id);
  }
  if (action === "renew" && owner && item.mode === "tip") {
    await db
      .prepare("UPDATE fulfillment SET details=NULL WHERE id=?")
      .run(row.id);
    item.details = null;
  }
  if (action === "cancel" && owner) {
    await db.prepare("UPDATE fulfillment SET slot=NULL WHERE id=?").run(row.id);
  }
  const source =
    item.asset === item.id
      ? item
      : item.asset
        ? await find(db, item.asset)
        : null;
  const pending = source && source.completed !== mask(source.size);
  if (pending && ["reserve", "deliver"].includes(action))
    throw new RequestError(
      "The merchant must finish uploading this file.",
      409,
    );
  return {
    ...(pending
      ? { pending: true, ...(owner ? { completed: source.completed } : {}) }
      : {}),
    ...(owner && item.details ? { details: item.details } : {}),
  };
}

// Only the original order owner can add parts. Each part is immutable and
// authenticated separately by the browser. No URLs or storage tokens are returned.
export async function partRequest(store, folder, id, tokenHash, body) {
  const { index, action } = body;
  const write = action === "upload";
  const part = await store.transaction("invoice:" + id, async (db) => {
    const row = await db
      .prepare(
        'SELECT ownerHash AS "ownerHash",buyerHash AS "buyerHash",status FROM private_orders WHERE id=?',
      )
      .get(id);
    deny(
      row &&
        (write
          ? row.ownerHash === tokenHash && row.status === "Open"
          : row.buyerHash === tokenHash && row.status === "Delivered"),
    );
    const item = await find(db, id);
    deny(item?.asset && (!write || item.asset === id));
    requireThat(
      Number.isInteger(index) &&
        index >= 0 &&
        index < Math.ceil(item.size / chunk),
      "Invalid file part.",
    );
    return item;
  });
  const length = Math.min(chunk, part.size - index * chunk) + 28;
  const bit = 2 ** index;
  const name =
    hash("asset:" + part.asset + ":" + part.proof) + "-" + index + ".bin";
  const cloud = !!process.env.VERCEL || !!process.env.BLOB_READ_WRITE_TOKEN;
  const path = cloud
    ? "orders/" + name
    : resolve(typeof folder === "string" ? folder : ".local", "chunks", name);
  if (write) {
    const data =
      typeof body.data === "string" ? Buffer.from(body.data, "base64") : null;
    requireThat(
      data?.length === length && data.toString("base64") === body.data,
      "Incorrect encrypted part length.",
    );
    if (Math.floor(part.completed / bit) % 2 === 0) {
      if (cloud) {
        try {
          await put(path, data, {
            access: "private",
            contentType: "application/octet-stream",
            addRandomSuffix: false,
            allowOverwrite: false,
          });
        } catch {
          // A previous response may have been lost. Never overwrite bytes.
          const prior = await get(path, { access: "private", useCache: false });
          if (
            !prior ||
            !Buffer.from(await new Response(prior.stream).arrayBuffer()).equals(
              data,
            )
          )
            throw Error("Upload failed");
        }
      } else {
        await mkdir(resolve(path, ".."), { recursive: true, mode: 0o700 });
        try {
          await writeFile(path, data, { mode: 0o600, flag: "wx" });
        } catch (e) {
          if (e.code !== "EEXIST" || !(await readFile(path)).equals(data))
            throw e;
        }
      }
      await store.transaction("invoice:" + id, (db) =>
        db
          .prepare(
            "UPDATE fulfillment SET completed=completed | CAST(? AS BIGINT) WHERE id=?",
          )
          .run(bit, id),
      );
    }
    return { index };
  }
  let data;
  if (cloud) {
    const result = await get(path, { access: "private" });
    if (!result) throw Error("Missing part");
    data = Buffer.from(await new Response(result.stream).arrayBuffer());
  } else data = await readFile(path);
  requireThat(data.length === length, "File part unavailable.", 503);
  return { index, data: data.toString("base64") };
}
