import { useState } from "react";
import { ShieldCheck, RefreshCw } from "lucide-react";
export function Proof() {
  const [running, start] = useState(false),
    [result, report] = useState("");
  const [proof, save] =
    useState<Awaited<ReturnType<typeof import("./pool").checkDemoProof>>>();
  const [checked, verified] =
    useState<
      Awaited<ReturnType<typeof import("./checkChain.mjs").checkChain>>
    >();
  const [checking, checkingNow] = useState(false);
  async function check() {
    if (!proof) return;
    checkingNow(true);
    try {
      verified(await proof.mainnet());
    } catch (e) {
      report(
        (e as Error).message.includes("rejected the proof")
          ? "Mainnet verifier rejected the proof."
          : "Local proof verified. Mainnet unavailable. Check the RPC and retry.",
      );
    } finally {
      checkingNow(false);
    }
  }
  async function prove() {
    save(undefined);
    verified(undefined);
    start(true);
    report("");
    try {
      const sdk = await import("./pool");
      const output = await sdk.checkDemoProof();
      save(output);
      const count = output.count;
      report(
        "Verified locally · " +
          count +
          " public signals · No transaction sent.",
      );
    } catch (e) {
      report(
        "Proof could not be verified. " + (e as Error).message.slice(0, 130),
      );
    } finally {
      start(false);
    }
  }
  return (
    <div className="stack">
      <h2>
        <ShieldCheck />
        Proof preview
      </h2>
      <p>
        Generate and verify a Privacy Pools v2 deposit proof on this device
        using synthetic inputs for 0.02 BNB. No wallet, gas or transfer
        required.
      </p>
      <button disabled={running || checking} onClick={prove}>
        {running ? (
          <>
            <RefreshCw className="spin" />
            Generating proof…
          </>
        ) : (
          "Verify sample proof"
        )}
      </button>
      {result && <div className="note">{result}</div>}
      {proof && !checked && (
        <>
          <small>
            Optional read-only RPC call. Sends this sample proof and its public
            inputs for verification.
          </small>
          <button onClick={check} disabled={checking}>
            {checking ? "Checking BNB Chain…" : "Check on BNB Chain"}
          </button>
        </>
      )}
      {checked && (
        <div className="stack">
          <strong className="green">
            Verified on BNB Chain · Block {checked.blockNumber}
          </strong>
          <a
            target="_blank"
            rel="noreferrer"
            href={"https://bscscan.com/address/" + checked.address}
          >
            View active verifier
          </a>
          <small>Read-only call. No deposit or transfer occurred.</small>
        </div>
      )}
    </div>
  );
}
