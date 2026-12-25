import { DEFAULT_CIRCUIT_MANIFEST } from "@0xbow/privacy-pools-v2-sdk";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
for (const name of [
  "deposit",
  "transact_1x1",
  "transact_1x2",
  "transact_1x3",
]) {
  const manifest = DEFAULT_CIRCUIT_MANIFEST[name];
  for (const [file, expected] of [
    [name + "_js/" + name + ".wasm", manifest.wasmSha256],
    ["groth16_pkey.zkey", manifest.provingKeySha256],
    ["groth16_vkey.json", manifest.verificationKeySha256],
  ]) {
    const path = "public/circuits/" + name + "/" + file;
    const bytes = await readFile(path).catch(() => null);
    if (bytes && sha(bytes) === expected) continue;
    if (!process.argv.includes("--fetch"))
      throw Error("Missing or mismatched " + path + ". Run npm run circuits.");
    const domain = file.endsWith("json")
      ? "raw.githubusercontent.com"
      : "media.githubusercontent.com/media";
    const url =
      "https://" +
      domain +
      "/0xbow-io/privacy-pools-v2-monorepo/main/packages/circuits/build/" +
      name +
      "/" +
      file;
    const r = await fetch(url);
    if (!r.ok) throw Error("Circuit download failed: " + file);
    const data = Buffer.from(await r.arrayBuffer());
    if (sha(data) !== expected)
      throw Error("SDK hash mismatch, refusing to install " + file);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }
  console.log(name + " verified against SDK manifest");
}
