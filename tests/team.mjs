import { target, persisted } from "./pg-harness.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { teamApi } from "../server/business.mjs";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

const token = () => randomBytes(32).toString("hex");
const short = () => token().slice(0, 32);
async function client(t, dir) {
  const app = teamApi(target(t, dir));
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.close();
    app.close();
  });
  const url = "http://127.0.0.1:" + server.address().port;
  return async function (
    key,
    body,
    status = 200,
    idempotency = "",
    path = "/",
  ) {
    const r = await fetch(url + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotency,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const answer = await r.json();
    assert.equal(r.status, status, JSON.stringify(answer).slice(0, 75));
    assert.equal(r.headers.get("Cache-Control"), "no-store");
    return answer;
  };
}
test("Opt-in business snapshots, least privilege and key lifecycle", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ms-teams-")),
    request = await client(t, dir),
    other = await client(t, dir);
  const owner = token(),
    otherOwner = token(),
    create = { action: "create" };
  await request(owner, null, 401);
  await request(owner, create);
  await request(owner, create);
  await request(otherOwner, create);
  const view = await request(owner, { action: "issue", role: "viewer" });
  const op = await request(owner, { action: "issue", role: "operator" });
  assert.match(op.token, /^[a-f0-9]{64}$/);
  await request(owner, { action: "issue", role: "owner" }, 400);
  for (const delegate of [view, op]) {
    await request(delegate.token, create, 403);
    await request(delegate.token, { action: "revoke", id: op.id }, 403);
    await request(
      delegate.token,
      { action: "publish", events: [], version: 0 },
      403,
    );
    await request(delegate.token, { action: "issue", role: "operator" }, 403);
    await request(
      delegate.token,
      { action: "review", id: short(), status: "Opened" },
      403,
    );
  }
  const event = {
    id: short(),
    time: Math.floor(Date.now() / 3600000) * 3600000,
    status: "Verified",
  };
  const publish = { action: "publish", events: [event], version: 0 };
  await request(
    owner,
    { ...publish, events: [{ ...event, customer: "sensitive" }] },
    400,
  );
  await request(
    owner,
    { ...publish, events: [{ ...event, time: event.time + 1 }] },
    400,
  );
  await request(owner, { ...publish, events: [event, event] }, 400);
  await request(owner, publish);
  await request(owner, publish, 409);
  const snapshot = await other(view.token, null, 200, "", "/events");
  assert.deepEqual(snapshot.events, [event]);
  assert.deepEqual(Object.keys(snapshot).sort(), [
    "events",
    "role",
    "updated",
    "version",
  ]);
  assert.deepEqual((await other(otherOwner)).events, []);
  await request(owner, { action: "publish", version: 1, events: [] });
  assert.deepEqual((await other(view.token)).events, []);
  await request(otherOwner, { action: "revoke", id: op.id }, 404);
  await request(owner, { action: "revoke", id: op.id });
  await other(op.token, null, 401);
  await other(op.token, create, 401);
  const audit = (await other(owner)).audit;
  assert.ok(
    audit.some((row) => row.event === "Revoked key" && row.target === op.id),
  );
  const file = await persisted(join(dir, "business.db"), "access");
  for (const secret of [owner, view.token, otherOwner, op.token])
    assert(!file.includes(secret));
});
test("Draft submission can be replayed safely across servers and only the owner can review", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ms-teams-")),
    a = await client(t, dir),
    b = await client(t, dir),
    owner = token();
  await a(owner, { action: "create" });
  const viewer = await a(owner, { action: "issue", role: "viewer" });
  const op = await a(owner, { action: "issue", role: "operator" });
  const draft = { action: "draft", title: "Design services", cents: 3850 },
    ref = short();
  await a(viewer.token, draft, 403, ref);
  await a(op.token, draft, 400);
  await a(op.token, { ...draft, cents: 0 }, 400, ref);
  await a(op.token, { ...draft, title: "A private project" }, 400, ref);
  await a(
    op.token,
    { ...draft, paymentId: "should never be accepted" },
    400,
    ref,
  );
  const pair = await Promise.all([
    a(op.token, draft, 200, ref),
    b(op.token, draft, 200, ref),
  ]);
  assert.deepEqual(pair[0], pair[1]);
  await b(op.token, { ...draft, cents: 3800 }, 409, ref);
  assert.equal((await b(owner)).drafts.length, 1);
  assert.equal((await b(op.token)).drafts, undefined);
  const review = { action: "review", id: pair[0].id, status: "Opened" };
  await a(op.token, review, 403);
  await a(owner, review);
  await a(owner, review, 409);
  assert.equal((await b(op.token, draft, 200, ref)).status, "Opened");
  assert.deepEqual((await b(owner)).drafts, []);
  assert.equal(
    (await b(owner)).audit.filter((a) => a.event === "Submitted draft").length,
    1,
  );
});
