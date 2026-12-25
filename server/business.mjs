// A separate, opt-in status mirror. It does not read wallet, store or payment records.
import { createHash, randomBytes } from "node:crypto";
import { storage } from "./database.mjs";

import { resolve } from "node:path";
const hash = (s) => createHash("sha256").update(s).digest("hex");
const randomId = () => randomBytes(16).toString("hex");
const id = (x) => typeof x === "string" && /^[a-f0-9]{32}$/.test(x);
const statuses = new Set([
  "Open",
  "Reserved",
  "Submitted",
  "Verified",
  "Delivered",
  "Expired",
  "Refunded",
  "Canceled",
  "Review",
]);
const titles = new Set([
  "Professional services",
  "Design services",
  "Monthly retainer",
  "Digital resources",
  "Consultation",
  "Software services",
  "Editorial services",
  "Photography",
]);
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function fail(status, message) {
  throw new ApiError(status, message);
}
function exact(obj, keys) {
  if (
    !obj ||
    typeof obj !== "object" ||
    Array.isArray(obj) ||
    Object.keys(obj).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(obj, k))
  )
    fail(400, "Unsupported fields.");
}
async function json(req) {
  if (
    req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    fail(415, "Use application/json.");
  let total = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    total += chunk.length;
    if (total > 96000) {
      req.resume();
      fail(413, "Payload too large.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    fail(400, "Expected a JSON object.");
  }
}
export function teamApi(dir = ".local") {
  const storeDb = storage(
    dir,
    "business.db",
    `
    CREATE TABLE IF NOT EXISTS access(id TEXT PRIMARY KEY, scope TEXT, credential TEXT UNIQUE, role TEXT, created INTEGER, revoked INTEGER);
    CREATE INDEX IF NOT EXISTS workspace_access ON access(scope);
    CREATE TABLE IF NOT EXISTS mirror(scope TEXT PRIMARY KEY, version INTEGER, updated INTEGER, events TEXT);
    CREATE TABLE IF NOT EXISTS review(id TEXT PRIMARY KEY, scope TEXT, actor TEXT, request TEXT, title TEXT, cents INTEGER, created INTEGER, status TEXT, UNIQUE(scope,actor,request));
    CREATE TABLE IF NOT EXISTS activity(scope TEXT, actor TEXT, event TEXT, target TEXT, stamp INTEGER);
    CREATE INDEX IF NOT EXISTS workspace_activity ON activity(scope);
  `,
  );
  async function operate(db, action, credential, body, requestId) {
    const insert = db.prepare("INSERT INTO access VALUES (?,?,?,?,?,NULL)");
    const member = db.prepare(
      "SELECT id,scope,role FROM access WHERE credential=? AND revoked IS NULL",
    );
    const snapshot = db.prepare("SELECT * FROM mirror WHERE scope=?");
    const log = db.prepare(
      "INSERT INTO activity(scope,actor,event,target,stamp) VALUES(?,?,?,?,?)",
    );
    const pending = db.prepare(
      "SELECT id, actor, title,cents,created,status FROM review WHERE scope=? AND status='Pending' ORDER BY created LIMIT 100",
    );

    const now = Date.now();
    const caller = await member.get(credential);
    if (action === "create") {
      exact(body, ["action"]);
      if (caller && caller.role !== "owner")
        fail(403, "Owner access required.");
      if (!caller) {
        if (
          await db
            .prepare("SELECT 1 FROM access WHERE credential=?")
            .get(credential)
        )
          fail(401, "Key revoked.");
        const scope = randomId(),
          actor = randomId();
        await insert.run(actor, scope, credential, "owner", now);
        await db
          .prepare("INSERT INTO mirror VALUES(?,0,?,?)")
          .run(scope, now, "[]");
        await log.run(scope, actor, "Created workspace", scope, now);
      }
      return { ok: true };
    }
    if (!caller) fail(401, "Access key was rejected.");
    const { scope, id: actor, role } = caller;
    const owner = role === "owner";
    const mirror = await snapshot.get(scope);
    const base = {
      role,
      version: mirror.version,
      updated: mirror.updated,
      events: JSON.parse(mirror.events),
    };
    if (action === "events") return base;
    if (action === "read") {
      if (!owner) return base;
      return {
        ...base,
        keys: await db
          .prepare(
            "SELECT id,role,created,revoked FROM access WHERE scope=? AND role!='owner' ORDER BY revoked IS NULL DESC, created DESC LIMIT 100",
          )
          .all(scope),
        drafts: await pending.all(scope),
        audit: await db
          .prepare(
            "SELECT actor,event,target,stamp FROM activity WHERE scope=? ORDER BY rowid DESC LIMIT 60",
          )
          .all(scope),
      };
    }
    if (action === "draft") {
      if (role === "viewer") fail(403, "Read access only.");
      exact(body, ["action", "title", "cents"]);
      if (!id(requestId))
        fail(400, "Use a random 32-character lowercase hex Idempotency-Key.");
      const { title, cents } = body;
      if (
        !titles.has(title) ||
        !Number.isSafeInteger(cents) ||
        cents < 1 ||
        cents > 1_000_000_000
      )
        fail(400, "Choose a supported title and positive integer USDT cents.");
      const existing = await db
        .prepare(
          "SELECT id,title,cents,status FROM review WHERE scope=? AND actor=? AND request=?",
        )
        .get(scope, actor, requestId);
      if (existing) {
        if (existing.title !== title || existing.cents !== cents)
          fail(409, "Idempotency key already used for different terms.");
        return { id: existing.id, status: existing.status };
      }
      if ((await pending.all(scope)).length >= 100)
        fail(409, "Review pending drafts before adding more.");
      const draft = randomId();
      await db
        .prepare("INSERT INTO review VALUES(?,?,?,?,?,?,?,?)")
        .run(draft, scope, actor, requestId, title, cents, now, "Pending");
      await log.run(scope, actor, "Submitted draft", draft, now);
      return { id: draft, status: "Pending" };
    }
    if (!owner) fail(403, "Owner access required.");
    if (action === "issue") {
      exact(body, ["action", "role"]);
      if (!["viewer", "operator"].includes(body.role))
        fail(400, "Choose viewer or operator.");
      if (
        (
          await db
            .prepare(
              "SELECT count(*) AS n FROM access WHERE scope=? AND revoked IS NULL",
            )
            .get(scope)
        ).n >= 51
      )
        fail(409, "Revoke an active key before adding more.");
      const token = randomBytes(32).toString("hex"),
        key = randomId();
      await insert.run(key, scope, hash(token), body.role, now);
      await log.run(scope, actor, "Issued " + body.role, key, now);
      return { id: key, token };
    }
    if (action === "revoke") {
      exact(body, ["action", "id"]);
      if (
        !id(body.id) ||
        !(
          await db
            .prepare(
              "UPDATE access SET revoked=? WHERE scope=? AND id=? AND role!='owner' AND revoked IS NULL",
            )
            .run(now, scope, body.id)
        ).changes
      )
        fail(404, "Active key not found.");
      await log.run(scope, actor, "Revoked key", body.id, now);
      return { ok: true };
    }
    if (action === "publish") {
      exact(body, ["action", "version", "events"]);
      if (mirror.version !== body.version)
        fail(409, "Snapshot changed. Refresh before publishing.");
      const seen = new Set();
      if (!Array.isArray(body.events) || body.events.length > 500)
        fail(400, "Send up to 500 events.");
      for (const event of body.events) {
        exact(event, ["id", "status", "time"]);
        if (
          !id(event.id) ||
          seen.has(event.id) ||
          !statuses.has(event.status) ||
          !Number.isSafeInteger(event.time) ||
          event.time <= 0 ||
          event.time % 3600000 !== 0 ||
          event.time > now
        )
          fail(
            400,
            "Expected unique opaque IDs, valid statuses and past hourly timestamps.",
          );
        seen.add(event.id);
      }
      await db
        .prepare(
          "UPDATE mirror SET version=version+1,updated=?,events=? WHERE scope=?",
        )
        .run(now, JSON.stringify(body.events), scope);
      await log.run(
        scope,
        actor,
        body.events.length ? "Published snapshot" : "Cleared snapshot",
        String(body.events.length),
        now,
      );
      return { version: mirror.version + 1 };
    }
    if (action === "review") {
      exact(body, ["action", "id", "status"]);
      if (!id(body.id) || !["Opened", "Dismissed"].includes(body.status))
        fail(400, "Choose Opened or Dismissed.");
      if (
        !(
          await db
            .prepare(
              "UPDATE review SET status=? WHERE scope=? AND id=? AND status='Pending'",
            )
            .run(body.status, scope, body.id)
        ).changes
      )
        fail(409, "Draft already reviewed or unavailable.");
      await log.run(scope, actor, body.status + " draft", body.id, now);
      return { ok: true };
    }
    fail(400, "Unsupported action.");
  }
  async function handle(req, res) {
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    try {
      if (!["GET", "POST"].includes(req.method)) fail(405, "Use GET or POST.");
      if (
        !["/", "/events"].includes(req.url) ||
        (req.method === "POST" && req.url !== "/")
      )
        fail(404, "Unknown endpoint.");
      if (
        req.headers["sec-fetch-site"] &&
        req.headers["sec-fetch-site"] !== "same-origin"
      )
        fail(403, "Use same-origin access.");
      const token = /^Bearer ([0-9a-f]{64})$/.exec(
        req.headers.authorization,
      )?.[1];
      if (!token) fail(401, "Expected an access key.");
      const body = req.method === "POST" ? await json(req) : null;
      const action =
        req.method === "POST"
          ? body?.action
          : req.url === "/events"
            ? "events"
            : "read";
      if (!action || (body && ["events", "read"].includes(action)))
        fail(400, "Unknown action.");
      const credential = hash(token);
      const result = await storeDb.transaction("member:" + credential, (db) =>
        operate(db, action, credential, body, req.headers["idempotency-key"]),
      );
      res.end(JSON.stringify(result));
    } catch (e) {
      res.statusCode = e instanceof ApiError ? e.status : 500;
      res.end(
        JSON.stringify({
          error:
            e instanceof ApiError ? e.message : "Team service unavailable.",
        }),
      );
    }
  }
  handle.close = () => typeof dir === "string" && storeDb.close();
  return handle;
}
