import { usePg, web } from "./pg-harness.mjs";
import { application } from "../server/start.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const data = mkdtempSync(join(tmpdir(), "mintshade-launch-"));
const server = application({
  data,
  apiHandler: usePg ? web : undefined,
  enableDemo: process.env.VITE_LIVE_ONLY !== "1",
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = "http://127.0.0.1:" + server.address().port;
try {
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.equal((await fetch(base + "/.local/store.db")).status, 404);
  assert.equal(
    (
      await fetch(base + "/api/business", {
        headers: { Origin: "https://unrelated.invalid" },
      })
    ).status,
    403,
  );
  assert.match(
    (await (await fetch(base + "/api/private/missing")).json()).error,
    /./,
  );
  const tests = process.argv.slice(2);
  for (const file of tests.length
    ? tests
    : ["flows", "wallet", "mobile", "release"]) {
    const child = spawn(process.execPath, ["tests/" + file + ".mjs"], {
      stdio: "inherit",
      env: { ...process.env, BASE_URL: process.env.BASE_URL || base },
    });
    const [code] = await once(child, "exit");
    assert.equal(code, 0, file + " browser suite");
  }
} finally {
  await new Promise((r) => server.close(r));
  rmSync(data, { recursive: true, force: true });
}
