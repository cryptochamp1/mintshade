import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Package,
  HandHeart,
  FileDown,
  Link2,
  KeyRound,
  BriefcaseBusiness,
  ShieldCheck,
  CloudUpload,
  FileCheck2,
} from "lucide-react";
import { Field, Modal } from "./ui";
import { PrivacyCheck } from "./Copilot";
import {
  checkFile,
  extensions,
  labels,
  validateProduct,
  type Product,
} from "./products";
import type { Offer } from "./model";
import "./products.css";

export const options = {
  digital: [
    FileDown,
    "Files & bundles",
    "Encrypted delivery after payment verification",
  ],
  license: [
    KeyRound,
    "One key per order",
    "Each checkout reserves one unused key",
  ],
  access: [
    Link2,
    "Courses & communities",
    "Your private link unlocks after payment verification",
  ],
  service: [
    BriefcaseBusiness,
    "Work & consultations",
    "Receive an encrypted brief and confirm completion",
  ],
  physical: [
    Package,
    "Shipped items",
    "Reserve stock and collect an encrypted delivery address",
  ],
  donation: [
    HandHeart,
    "Tips & contributions",
    "Supporters can pay your suggestion or request a new amount",
  ],
} as const;
export function Picker({ select }: { select: (value: Product) => void }) {
  return (
    <div className="kind-grid">
      {(Object.keys(options) as Product[]).map((type) => {
        const [Icon, sub] = options[type];
        return (
          <button
            type="button"
            key={type}
            data-kind={type}
            onClick={() => select(type)}
          >
            <i>
              <Icon />
            </i>
            <span>
              <b>{labels[type]}</b>
              <small>{sub}</small>
            </span>
            <ArrowRight className="kind-next" />
          </button>
        );
      })}
    </div>
  );
}
export function ProductEditor({
  initial,
  store,
  close,
  save,
  repeat,
}: {
  initial: Offer;
  store: string;
  close: () => void;
  save: (o: Offer, store: string) => Promise<void>;
  repeat: boolean;
}) {
  const [o, set] = useState(initial),
    [merchant, rename] = useState(store),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const [keys, edit] = useState(o.codes?.join("\n") || "");
  const type = o.product;
  function change(product?: Product) {
    fail("");
    edit("");
    set(
      ({ id, kind, title, price, desc, internalNote, image, active, due }) => ({
        id,
        kind,
        title,
        price,
        desc,
        internalNote,
        image,
        active,
        due,
        product,
        delivery: product === "digital" ? "File" : "Manual",
        stock: product === "physical" ? 1 : undefined,
      }),
    );
  }
  if (!type)
    return (
      <Modal title="New product" close={close}>
        <div className="kind-chooser">
          <p>What would you like to sell?</p>
          <Picker select={change} />
          <small>
            <ShieldCheck /> One private checkout for each buyer
          </small>
        </div>
      </Modal>
    );
  const [Icon, , description] = options[type];
  function attach(f?: File) {
    if (!f) return;
    try {
      checkFile(f.name, f.size);
      set({
        ...o,
        filename: f.name,
        upload: f,
        file: undefined,
        asset: undefined,
      });
      fail("");
    } catch (e) {
      fail((e as Error).message);
      set({
        ...o,
        filename: undefined,
        upload: undefined,
        file: undefined,
        asset: undefined,
      });
    }
  }
  return (
    <Modal title={repeat ? "New checkout" : labels[type]} close={close}>
      <form
        className="product-form stack"
        autoComplete="off"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          wait(true);
          try {
            if (!merchant.trim() || !o.title.trim())
              throw Error("Enter a merchant and product name.");
            const next = {
              ...o,
              title: o.title.trim(),
              codes:
                type === "license"
                  ? keys
                      .split(/\r?\n/)
                      .map((v) => v.trim())
                      .filter(Boolean)
                  : undefined,
            };
            validateProduct(next);
            await save(next, merchant.trim());
            close();
          } catch (e) {
            fail((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        <div className="kind-summary">
          <Icon />
          <span>{description}</span>
          {!repeat && (
            <button type="button" onClick={() => change()}>
              <ArrowLeft /> Change
            </button>
          )}
        </div>
        <div className="kind-row">
          <Field name="Merchant name">
            <input
              required
              maxLength={64}
              value={merchant}
              placeholder="Studio name"
              onChange={(e) => rename(e.target.value)}
            />
          </Field>
          <Field
            name={type === "donation" ? "Suggested (USDT)" : "Amount (USDT)"}
          >
            <input
              required
              type="number"
              inputMode="decimal"
              min=".01"
              step=".01"
              max="10000000"
              placeholder="0.00"
              value={o.price || ""}
              onChange={(e) => set({ ...o, price: +e.target.value })}
            />
          </Field>
        </div>
        <Field name="Product name">
          <input
            required
            maxLength={72}
            value={o.title}
            placeholder={
              {
                digital: "Studio sample pack",
                license: "Editor Pro · one device",
                access: "Design course",
                service: "Portfolio review",
                physical: "Studio print · shipping included",
                donation: "Support my work",
              }[type]
            }
            onChange={(e) => set({ ...o, title: e.target.value })}
          />
        </Field>
        <PrivacyCheck
          title={o.title}
          store={merchant}
          onChange={(title) => set({ ...o, title })}
        />
        {type === "digital" && (
          <>
            <label
              className="kind-upload"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                attach(e.dataTransfer.files[0]);
              }}
            >
              {o.filename ? <FileCheck2 /> : <CloudUpload />}
              <b>{o.filename ? "Selected · " + o.filename : "Choose a file"}</b>
              <small>
                {o.filename
                  ? "Tap to replace"
                  : "Documents, images, video, audio or ZIP · 100 MB"}
              </small>
              <input
                aria-label="Delivery file"
                type="file"
                accept={extensions}
                onChange={(e) => {
                  attach(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <small>
              Encrypted on this device. Upload finishes when you back up and
              share. Keep your original file.
            </small>
          </>
        )}
        {type === "license" && (
          <div>
            <Field name="License keys">
              <textarea
                required
                rows={4}
                maxLength={25800}
                spellCheck={false}
                autoCapitalize="off"
                value={keys}
                placeholder="Paste one key per line"
                onChange={(e) => edit(e.target.value)}
              />
            </Field>
            <small>
              {keys.split(/\r?\n/).filter((x) => x.trim()).length} / 100 keys ·
              Used keys are skipped. Saved in your encrypted records.
            </small>
          </div>
        )}
        {type === "access" && (
          <div>
            <Field name="Private access link">
              <input
                type="url"
                required
                maxLength={2000}
                spellCheck={false}
                autoCapitalize="off"
                value={o.access || ""}
                placeholder="https://…"
                onChange={(e) => set({ ...o, access: e.target.value })}
              />
            </Field>
            <small>
              Use an HTTPS invite or course page. Buyers can forward the link.
            </small>
          </div>
        )}
        {type === "physical" && (
          <div>
            <Field name="Total inventory">
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max="1000000"
                step="1"
                required
                value={o.stock || ""}
                onChange={(e) => set({ ...o, stock: +e.target.value })}
              />
            </Field>
            <small>
              One item per checkout. Include shipping in your price. Increase
              the total to restock.
            </small>
          </div>
        )}
        {type === "service" && (
          <small>
            Buyers provide a contact and a project brief. Arrange timing
            directly with them.
          </small>
        )}
        {type === "donation" && (
          <small>
            New amounts require your approval in Orders. A receipt is issued
            after verification.
          </small>
        )}
        <details className="product-extra">
          <summary>
            Notes & due date <small>Optional</small>
          </summary>
          <Field name="Private product description">
            <textarea
              rows={2}
              maxLength={500}
              value={o.desc}
              onChange={(e) => set({ ...o, desc: e.target.value })}
            />
          </Field>
          <Field name="Private merchant note">
            <textarea
              rows={2}
              maxLength={500}
              value={o.internalNote || ""}
              onChange={(e) => set({ ...o, internalNote: e.target.value })}
            />
          </Field>
          <Field name="Due date (optional)">
            <input
              type="date"
              value={o.due || ""}
              min={new Date().toLocaleDateString("sv-SE")}
              onChange={(e) => set({ ...o, due: e.target.value || undefined })}
            />
          </Field>
        </details>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
        <button className="primary" disabled={busy}>
          Review checkout <ArrowRight />
        </button>
        <small className="kind-foot">
          <ShieldCheck /> Only the name, store, type, price and due date appear
          in the order summary.
        </small>
      </form>
    </Modal>
  );
}
