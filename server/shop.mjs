import { storage } from "./database.mjs";

import { createHash, randomUUID } from "node:crypto";
import { resolve } from "node:path";

export function shop(folder = resolve(".local")) {
  const storeDb = storage(
    folder,
    "store.db",
    "CREATE TABLE IF NOT EXISTS shops(id TEXT PRIMARY KEY, data TEXT); CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,shop TEXT,offer TEXT,body TEXT,asset TEXT); CREATE INDEX IF NOT EXISTS by_shop ON orders(shop)",
  );
  const fail = (error, code = 400) => {
    throw Object.assign(new Error(error), { code });
  };
  const handler = async (req, res) => {
    const send = (json, status = 200) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(json));
    };
    try {
      const [action, id, extra] = req.url
        .split("?")[0]
        .split("/")
        .filter(Boolean);
      if (extra || !/^[a-f0-9-]{32,36}$/.test(id)) fail("Unknown link", 404);
      const post = req.method === "POST";
      if (!post && req.method !== "GET") fail("Invalid method", 405);
      let body = {};
      if (post) {
        if (!req.headers["content-type"]?.startsWith("application/json"))
          fail("JSON required");
        let n = 0,
          chars = [];
        for await (const buf of req) {
          if ((n += buf.length) > 4000000) fail("Store exceeds 4 MB", 413);
          chars.push(buf);
        }
        body = JSON.parse(Buffer.concat(chars).toString());
      }
      const auth = () => {
        const token = req.headers.authorization?.slice(7);
        if (
          !token ||
          createHash("sha256").update(token).digest("hex").slice(0, 32) !== id
        )
          fail("Merchant key required", 403);
      };
      const result = await storeDb.transaction("store:" + id, async (db) => {
        if (action === "manage") {
          auth();
          if (post) {
            if (
              typeof body.store !== "string" ||
              !Array.isArray(body.offers) ||
              body.offers.some(
                (o) =>
                  !Number.isFinite(o.price) ||
                  o.price < 0.01 ||
                  o.price > 1e7 ||
                  !["product", "link", "invoice"].includes(o.kind) ||
                  typeof o.title !== "string" ||
                  typeof o.image !== "string" ||
                  (!["ink", "mint", "./shore.webp", ""].includes(o.image) &&
                    !/^data:image\/(jpeg|png|webp);base64,/.test(o.image)),
              )
            )
              fail("Invalid listing");
            await db
              .prepare(
                "INSERT INTO shops VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
              )
              .run(id, JSON.stringify(body));
          }
          const orders = (
            await db
              .prepare(
                "SELECT body FROM orders WHERE shop=? ORDER BY rowid DESC",
              )
              .all(id)
          ).map((r) => JSON.parse(r.body));
          return { orders };
        }
        if (action === "update" && post) {
          auth();
          const row = await db
            .prepare("SELECT body FROM orders WHERE id=? AND shop=?")
            .get(body.id, id);
          if (!row) fail("Order not found", 404);
          const order = JSON.parse(row.body);
          if (
            !["Delivered", "Refunded"].includes(body.status) ||
            order.status === "Refunded"
          )
            fail("Invalid order state");
          order.status = body.status;
          await db
            .prepare("UPDATE orders SET body=? WHERE id=?")
            .run(JSON.stringify(order), body.id);
          return order;
        }
        if (action !== "shop") fail("Invalid route", 404);
        const row = await db
          .prepare("SELECT data FROM shops WHERE id=?")
          .get(id);
        if (!row) fail("Store not published", 404);
        const { store, about, offers } = JSON.parse(row.data);
        if (!post) {
          const target = new URL(req.url, "http://localhost").searchParams.get(
            "offer",
          );
          return {
            store,
            about,
            offers: offers
              .filter(
                (o) => o.active && (o.kind === "product" || o.id === target),
              )
              .map(({ file, customer, ...o }) => o),
          };
        }
        const item = offers.find((o) => o.id === body.offer && o.active);
        if (!item || item.price !== body.price)
          fail("Listing changed. Refresh before checking out.", 409);
        const prior = await db
          .prepare("SELECT * FROM orders WHERE id=?")
          .get(body.id);
        if (prior) {
          if (prior.shop !== id || prior.offer !== item.id)
            fail("Order conflict", 409);
          return {
            order: JSON.parse(prior.body),
            file:
              JSON.parse(prior.body).status === "Refunded" ? null : prior.asset,
          };
        }
        if (!/^[a-f0-9]{32}$/.test(body.id)) fail("Invalid order ID");
        if (
          item.kind === "invoice" &&
          (await db
            .prepare("SELECT id FROM orders WHERE shop=? AND offer=?")
            .get(id, item.id))
        )
          fail("Invoice already paid", 409);
        const order = {
          id: body.id,
          offer: item.id,
          title: item.title,
          price: item.price,
          time: Date.now(),
          kind: item.kind,
          status: item.file
            ? "Delivered"
            : item.kind === "product"
              ? "Awaiting delivery"
              : "Paid",
        };
        await db
          .prepare(
            "INSERT INTO orders(id,shop,offer,body,asset) VALUES (?,?,?,?,?)",
          )
          .run(body.id, id, item.id, JSON.stringify(order), item.file || null);
        return { order, file: item.file };
      });
      send(result);
    } catch (e) {
      const code =
        e.code === "23505" ? 409 : Number.isInteger(e.code) ? e.code : 400;
      send(
        {
          error: Number.isInteger(e.code) ? e.message : "Invalid store request",
        },
        code,
      );
    }
  };
  handler.close = () => typeof folder === "string" && storeDb.close();
  return handler;
}
