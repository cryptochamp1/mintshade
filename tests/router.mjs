import test from "node:test";
import assert from "node:assert/strict";
import { GET, POST } from "../api/router.js";
const root = "https://merchant.example";
const path = "/api/private/" + "a".repeat(32);
test("Serverless routes reject unsafe requests and never fall back to local files", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env = {
    ...env,
    PUBLIC_ORIGIN: root,
    DATABASE_URL: "",
    ENABLE_DEMO: "0",
  };
  for (const [resource, options, status] of [
    [path, { headers: { origin: "https://other.example" } }, 403],
    [path, { method: "POST", headers: { "content-length": "4500001" } }, 413],
    [path + "/invalid", {}, 404],
    ["/api/shop/" + "b".repeat(32), {}, 404],
    ["/api/router?msroute=business/events", {}, 503],
    [path, {}, 503],
  ]) {
    const response = await (options.method === "POST" ? POST : GET)(
      new Request(root + resource, options),
    );
    assert.equal(response.status, status);
    assert.equal(response.headers.get("cache-control"), "no-store");
    if (status === 503)
      assert.deepEqual(await response.json(), {
        error: "Merchant service unavailable.",
      });
  }
});
