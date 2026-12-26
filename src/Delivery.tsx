import { phone } from "./mobileSession";
import { useEffect, useState } from "react";
import { Check, FileDown, LockKeyhole, ExternalLink } from "lucide-react";
import { CopyBox, Field } from "./ui";
import { service, type Checkout, type FileItem } from "./settlement";
import { downloadAsset } from "./products";

export function DetailsForm({
  physical,
  onChange,
  disabled,
}: {
  physical: boolean;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [ready, set] = useState(false);
  return (
    <form
      className="panel stack buyer-details"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const values = ["contact", "request"].map((k) =>
          String(data.get(k)).trim(),
        );
        if (!values.every(Boolean)) {
          e.currentTarget.querySelector("textarea")?.focus();
          return;
        }
        set(true);
        onChange(values.join("\n\n"));
      }}
    >
      <h3>{physical ? "Shipping details" : "Service details"}</h3>
      <small>
        <LockKeyhole size={14} /> Encrypted for the merchant. Sent when you
        confirm payment. Never enter wallet secrets.
      </small>
      <Field
        name={physical ? "Recipient name & contact" : "Email or contact handle"}
      >
        <input
          readOnly={ready}
          required
          name="contact"
          maxLength={160}
          pattern=".*\S.*"
          placeholder={
            physical
              ? "Name, email or phone"
              : "How should the seller reach you?"
          }
        />
      </Field>
      <Field name={physical ? "Shipping address" : "Project brief"}>
        <textarea
          readOnly={ready}
          required
          name="request"
          rows={3}
          maxLength={1100}
          placeholder={
            physical
              ? "Street, city, postal code and country"
              : "What would you like the seller to do?"
          }
        />
      </Field>
      {ready ? (
        <button
          type="button"
          key="edit"
          disabled={disabled}
          onClick={() => {
            set(false);
            onChange("");
          }}
        >
          <Check /> Details saved · Edit
        </button>
      ) : (
        <button className="primary" key="save">
          Continue to payment
        </button>
      )}
    </form>
  );
}
export function CustomTip({ link }: { link: Checkout }) {
  const [value, set] = useState(""),
    [message, show] = useState(""),
    [busy, wait] = useState(false);
  return (
    <details>
      <summary>Give another amount</summary>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          wait(true);
          try {
            await service(link, "suggest", { suggestion: +value });
            show("Requested. Keep this link for the approved quote.");
          } catch (e) {
            show((e as Error).message);
            wait(false);
          }
        }}
      >
        <Field name="Donation (USDT)">
          <input
            required
            type="number"
            inputMode="decimal"
            min=".01"
            max="10000000"
            step=".01"
            value={value}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <small>
          This pauses the current quote until the merchant signs a fresh one. No
          funds move.
        </small>
        <button disabled={busy || +value === Number(link.price)}>
          Request this amount
        </button>
        {message && <small role="status">{message}</small>}
      </form>
    </details>
  );
}
export function Delivered({ item, link }: { item: FileItem; link: Checkout }) {
  const [url, set] = useState(""),
    [percent, progress] = useState<number>(),
    [err, fail] = useState("");
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  if (item.license)
    return (
      <div className="stack private-delivery">
        <b>Your license key</b>
        <CopyBox label="Copy key" value={item.license} />
      </div>
    );
  if (item.access)
    return (
      <div className="stack private-delivery">
        <b>Your access link</b>
        <small>
          Opening {new URL(item.access).host} shares your connection with that
          site.
        </small>
        <a
          className="button primary"
          target="_blank"
          rel="noopener noreferrer"
          href={item.access}
        >
          Open access link <ExternalLink />
        </a>
        <CopyBox label="Copy link" value={item.access} />
      </div>
    );
  if (item.tracking)
    return (
      <div className="private-delivery">
        <b>Shipping update</b>
        <p>{item.tracking}</p>
      </div>
    );
  const asset = item.asset;
  if (asset && phone())
    return (
      <div className="stack private-delivery">
        <b>{asset.filename}</b>
        <p>
          Open this checkout in your phone browser to decrypt and save the file.
          Keep the link private.
        </p>
        <CopyBox
          label="Copy link"
          value={location.origin + "/#pay/" + link.fragment}
        />
      </div>
    );
  return (
    <div className="stack private-delivery">
      {asset && !url ? (
        <>
          <b>{asset.filename}</b>
          <small>
            {(asset.size / 1024 / 1024).toFixed(2)} MB · Only open files from
            trusted sellers.
          </small>
          {percent !== undefined ? (
            <>
              <progress value={percent} max={100} />
              <small role="status">Decrypting · {percent}%</small>
            </>
          ) : (
            <button
              className="primary"
              onClick={async () => {
                fail("");
                progress(0);
                try {
                  const blob = await downloadAsset(
                    asset,
                    link.code,
                    link.key,
                    progress,
                  );
                  set(URL.createObjectURL(blob));
                } catch {
                  fail(
                    "Download incomplete or failed verification. Retry or contact the seller.",
                  );
                } finally {
                  progress(undefined);
                }
              }}
            >
              <LockKeyhole /> Decrypt file
            </button>
          )}
          {err && <small className="error">{err}</small>}
        </>
      ) : (
        <a
          className="button primary"
          href={url || item.file}
          download={item.filename}
        >
          <FileDown /> Download {item.filename}
        </a>
      )}
    </div>
  );
}
