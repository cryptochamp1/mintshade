// Read-only integration check. No accounts, transaction signing, deposits or token transfers.
import {
  ProofService,
  Groth16Prover,
  CryptoService,
  DEFAULT_CIRCUIT_MANIFEST,
} from "@0xbow/privacy-pools-v2-sdk";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { parseEther, toHex } from "viem";
import { checkChain } from "../src/checkChain.mjs";

async function bytes(path, hash) {
  const data = await readFile("public/circuits/deposit/" + path);
  assert.equal(createHash("sha256").update(data).digest("hex"), hash);
  return new Uint8Array(data);
}
const m = DEFAULT_CIRCUIT_MANIFEST.deposit;
const service = new ProofService({
  groth16Prover: new Groth16Prover(),
  circuitArtifacts: {
    getWasm: () => bytes("deposit_js/deposit.wasm", m.wasmSha256),
    getProvingKey: () => bytes("groth16_pkey.zkey", m.provingKeySha256),
    getVerificationKey: () =>
      bytes("groth16_vkey.json", m.verificationKeySha256),
  },
});
const rng = new CryptoService();
async function verify() {
  const proof = await service.proveDeposit({
    tokenId: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
    value: toHex(parseEther("0.02")),
    context: "0x01",
    noteAddressHash: rng.generateSecret(),
    depositSecret: rng.generateSecret(),
  });
  assert.equal(await service.verifyDeposit(proof), true);
  const result = await checkChain(
    service.formatForChain(proof),
    process.env.BSC_RPC,
  );
  console.log(JSON.stringify(result, null, 2));
}
verify()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
