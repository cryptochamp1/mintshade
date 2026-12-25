// Creates and removes only a randomly named database on loopback.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { postgres } from "../server/database.mjs";
const url = new URL(
  process.env.TEST_DATABASE_URL || "postgres://localhost/postgres",
);
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.search)
  throw Error(
    "Use a local PostgreSQL maintenance URL without query parameters.",
  );
const admin = postgres(url.href);
const name = "mintshade_test_" + randomBytes(8).toString("hex");
url.pathname = "/" + name;
const env = {
  ...process.env,
  TEST_DATABASE_URL: url.href,
  DATABASE_URL: url.href,
  DATABASE_URL_UNPOOLED: url.href,
  MINTSHADE_TEST_PG: "1",
  PUBLIC_ORIGIN: "",
  VITE_LIVE_ONLY: "0",
  ENABLE_DEMO: "1",
  BASE_URL: "",
};
async function run(...args) {
  const child = spawn(process.execPath, args, { env, stdio: "inherit" });
  const [code] = await once(child, "exit");
  if (code !== 0) throw Error("Failed " + args.join(" "));
}
let created = false;
try {
  await admin.pool.query("CREATE DATABASE " + name);
  created = true;
  await run("scripts/migrate.mjs");
  await run("scripts/migrate.mjs");
  await run("scripts/check-db.mjs");
  await run("tests/import.mjs");
  await run(
    "--test",
    "tests/private-service.mjs",
    "tests/team.mjs",
    "tests/store.mjs",
    "tests/sdk-reconciliation.mjs",
  );
  if (!process.argv.includes("--services-only")) {
    await run("tests/private-flow.mjs");
    await run("tests/copilot-ui.mjs");
    await run("tests/production.mjs", "flows", "wallet");
  }
  console.log("PASS PostgreSQL integration");
} finally {
  if (created)
    await admin.pool.query("DROP DATABASE " + name + " WITH (FORCE)");
  await admin.close();
}
