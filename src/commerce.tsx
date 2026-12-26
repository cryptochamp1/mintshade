import { ProductEditor } from "./ProductEditor";
import { checkFile, extensions, type Product } from "./products";
import { useState, useEffect } from "react";
import {
  Check,
  Download,
  ImagePlus,
  ArrowLeft,
  ShoppingBag,
  Edit3,
  Plus,
  Share2,
  ExternalLink,
  ShieldCheck,
  Link2,
  FileText,
  Eye,
  EyeOff,
} from "lucide-react";
import {
  api,
  State,
  id,
  Offer,
  Order,
  money,
  hosted,
  when,
  InvoiceDraft,
} from "./model";
import { Field, Logo, Line, Modal, Share } from "./ui";
import { DraftAssistant, PrivacyCheck } from "./Copilot";
import type { Draft } from "./copilotEngine";
type Kind = Offer["kind"];
const typeName = {
  product: "product",
  invoice: "invoice",
  link: "payment link",
};
function Art({ item }: { item: Offer }) {
  return (
    <div
      className={
        "art " +
        (item.image === "ink" || item.image === "mint" ? item.image : "")
      }
    >
      {item.image === "ink" || item.image === "mint" ? (
        <strong>{item.title}</strong>
      ) : item.image ? (
        <img src={item.image} alt="" />
      ) : item.kind === "product" ? (
        <ShoppingBag />
      ) : item.kind === "invoice" ? (
        <FileText />
      ) : (
        <Link2 />
      )}
    </div>
  );
}
export type Composition = {
  product?: Product;
  kind: Kind;
  draft?: Draft;
  item?: Offer;
  customerId?: string;
  scheduleId?: string;
  store?: string;
};
export function Editor({
  kind,
  item,
  close,
  save,
  privateStore,
  composition,
  connected,
}: {
  kind: Kind;
  item?: Offer;
  close: () => void;
  save: (x: Offer, merchant: string) => Promise<void>;
  privateStore?: string;
  composition?: Composition;
  connected?: boolean;
}) {
  const isPrivate = privateStore !== undefined;
  const [merchant, setMerchant] = useState(privateStore || "");
  const [o, set] = useState<Offer>(
    item ||
      composition?.item || {
        id: id(),
        kind,
        title: "",
        desc: "",
        price: 0,
        image: "",
        active: true,
        delivery: composition?.draft?.delivery ?? "Manual",
        ...(isPrivate && composition
          ? {
              customerId: composition.customerId,
              scheduleId: composition.scheduleId,
              title: composition.draft?.title || "",
              price: composition.draft?.price || 0,
              desc: composition.draft?.desc || "",
              internalNote: composition.draft?.privateNote,
              due: composition.draft?.due,
            }
          : {}),
      },
  );
  const [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [reading, read] = useState(false);
  if (isPrivate && kind === "product") {
    const product =
      o.product ??
      composition?.product ??
      (o.delivery === "File"
        ? "digital"
        : composition?.item
          ? "service"
          : undefined);
    return (
      <ProductEditor
        initial={{
          ...o,
          product,
          delivery: product === "digital" ? "File" : "Manual",
          stock: o.stock ?? (product === "physical" ? 1 : undefined),
        }}
        repeat={!!composition?.item}
        store={merchant}
        save={save}
        close={close}
      />
    );
  }
  function file(f: File | undefined, image: boolean) {
    if (!image)
      set((prev) => ({ ...prev, file: undefined, filename: undefined }));
    if (!f) return;
    if (isPrivate && !image) {
      set((prev) => ({ ...prev, upload: undefined }));
      try {
        checkFile(f.name, f.size);
      } catch (e) {
        return fail((e as Error).message);
      }
      if (
        f.size > 1000000 ||
        !/\.(pdf|jpg|txt|webp|png)$/i.test(f.name) ||
        !/^(text\/plain|application\/pdf|image\/(jpeg|png|webp))$/.test(f.type)
      ) {
        set((prev) => ({ ...prev, upload: f, filename: f.name }));
        return fail("");
      }
    }
    if (
      !f.size ||
      f.size > (isPrivate ? 1000000 : 1200000) ||
      (image && !/^image\/(jpeg|png|webp)$/.test(f.type)) ||
      (!image && !/\.(txt|pdf|png|jpg|webp)$/i.test(f.name)) ||
      (isPrivate &&
        !/^(text\/plain|application\/pdf|image\/(jpeg|png|webp))$/.test(f.type))
    )
      return fail(
        isPrivate
          ? "Choose a PDF, TXT, JPG, PNG or WebP file up to 1 MB."
          : "Select a supported file under 1.2 MB.",
      );
    read(true);
    const r = new FileReader();
    r.onerror = () => fail("Could not read this file. Select another one.");
    r.onloadend = () => read(false);
    r.onload = () => {
      set((prev) => ({
        ...prev,
        ...(image
          ? { image: String(r.result) }
          : { file: String(r.result), filename: f.name }),
      }));
      fail("");
    };
    r.readAsDataURL(f);
  }
  return (
    <Modal
      close={close}
      title={
        isPrivate
          ? kind === "product"
            ? "Private product checkout"
            : "New private invoice"
          : (item ? "Edit " : "New ") + typeName[kind]
      }
    >
      <form
        className="stack"
        autoComplete={isPrivate ? "off" : undefined}
        onSubmit={async (e) => {
          e.preventDefault();
          if (reading || busy) return;
          wait(true);
          try {
            if (
              !Number.isFinite(o.price) ||
              o.price < 0.01 ||
              o.price > 10000000
            )
              throw Error("Enter a valid price.");
            if (!o.title.trim()) throw Error("Enter a title.");
            if (isPrivate && !merchant.trim())
              throw Error("Enter a merchant name.");
            if (o.delivery === "File" && !o.file && !o.upload)
              throw Error("Attach the delivery file.");
            await save({ ...o, title: o.title.trim() }, merchant.trim());
            close();
          } catch (e) {
            fail((e as Error).message);
          } finally {
            wait(false);
          }
        }}
      >
        {isPrivate && (
          <>
            <div className="note">
              <ShieldCheck />
              <span>
                BNB Chain mainnet · Choose payment options and review the
                10-minute quote in your wallet.
              </span>
            </div>
            {!reading && (
              <DraftAssistant
                onApply={(d) =>
                  set({
                    ...o,
                    title: d.title,
                    desc: d.desc || "",
                    price: d.price ?? 0,
                    internalNote: d.privateNote,
                    due: d.due,
                    upload: undefined,
                    file: undefined,
                    filename: undefined,
                    delivery: d.delivery ?? "Manual",
                  })
                }
              />
            )}
            <Field name="Merchant name">
              <input
                required
                maxLength={64}
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
              />
            </Field>
          </>
        )}
        {kind === "product" && !isPrivate && (
          <label className="upload">
            {o.image && <Art item={o} />}
            <ImagePlus /> Add cover image
            <input
              hidden
              disabled={reading}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => file(e.target.files?.[0], true)}
            />
          </label>
        )}
        {kind === "invoice" && !isPrivate && (
          <>
            <Field name="Customer">
              <input
                required
                maxLength={80}
                placeholder="Name or email"
                value={o.customer || ""}
                onChange={(e) => set({ ...o, customer: e.target.value })}
              />
            </Field>
            <Field name="Due date">
              <input
                type="date"
                required
                value={o.due || ""}
                onChange={(e) => set({ ...o, due: e.target.value })}
              />
            </Field>
          </>
        )}
        <Field name={kind === "product" ? "Product name" : "Payment for"}>
          <input
            autoFocus
            required
            maxLength={72}
            value={o.title}
            onChange={(e) => set({ ...o, title: e.target.value })}
            placeholder="Design kit"
          />
        </Field>
        {isPrivate && (
          <>
            <PrivacyCheck
              title={o.title}
              store={merchant}
              onChange={(title) => set({ ...o, title })}
            />
            <Field name="Due date (optional)">
              <input
                type="date"
                value={o.due || ""}
                min={new Date().toLocaleDateString("sv-SE")}
                onChange={(e) =>
                  set({ ...o, due: e.target.value || undefined })
                }
              />
            </Field>
            <Field name="Private merchant note">
              <textarea
                rows={2}
                maxLength={500}
                value={o.internalNote || ""}
                placeholder="Only saved in encrypted merchant records"
                onChange={(e) => set({ ...o, internalNote: e.target.value })}
              />
            </Field>
            {kind === "product" && (
              <Field name="Private product description">
                <textarea
                  rows={2}
                  maxLength={500}
                  value={o.desc}
                  onChange={(e) => set({ ...o, desc: e.target.value })}
                />
              </Field>
            )}
          </>
        )}
        <Field name="Amount (USDT)">
          <input
            type="number"
            required
            min=".01"
            max="10000000"
            step=".01"
            placeholder="0.00"
            value={o.price || ""}
            onChange={(e) => set({ ...o, price: +e.target.value })}
          />
        </Field>
        {!isPrivate && (
          <Field name="Description">
            <textarea
              maxLength={480}
              value={o.desc}
              onChange={(e) => set({ ...o, desc: e.target.value })}
              placeholder="What is included?"
            />
          </Field>
        )}
        {(kind === "product" || isPrivate) && (
          <>
            <Field name="Delivery">
              <select
                disabled={reading}
                value={o.delivery}
                onChange={(e) =>
                  set({
                    ...o,
                    delivery: e.target.value,
                    upload: undefined,
                    file: undefined,
                    filename: undefined,
                  })
                }
              >
                <option>Manual</option>
                <option>File</option>
              </select>
            </Field>
            {o.delivery === "File" && (
              <Field
                name={
                  isPrivate
                    ? "Private file · Up to 100 MB"
                    : "Demo file · PDF, text or image up to 1.2 MB"
                }
              >
                {(o.file || o.upload) && o.filename && (
                  <small>
                    Selected · {o.filename}. Choose a file to replace it.
                  </small>
                )}
                <input
                  type="file"
                  disabled={reading}
                  accept={isPrivate ? extensions : ".txt,.pdf,.png,.jpg,.webp"}
                  onChange={(e) => file(e.target.files?.[0], false)}
                />
              </Field>
            )}
          </>
        )}
        {isPrivate ? (
          <small>
            The buyer sees the merchant, title, price and due date. Notes and
            customer records stay encrypted on your device. Share the invoice
            link only with the buyer.
            {!hosted &&
              " Use the hosted web app to send invoices and deliver files."}
          </small>
        ) : (
          <small>
            Demo listing. Use sample data only.{" "}
            {hosted
              ? "Anyone with the link can simulate a purchase and download demo files."
              : "Stored on this device."}
          </small>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button disabled={busy || reading} className="primary">
          {reading
            ? "Reading file…"
            : isPrivate
              ? connected
                ? "Review private invoice"
                : "Continue to live wallet"
              : item
                ? "Save changes"
                : kind === "product"
                  ? "Publish product"
                  : "Create " + typeName[kind]}
        </button>
      </form>
    </Modal>
  );
}

export function PrivateInvoices({
  store,
  request,
  orders,
}: {
  store: string;
  request: (draft: InvoiceDraft) => void;
  orders: () => void;
}) {
  const [editing, edit] = useState(false);
  return (
    <section className="panel private-invoices" aria-label="Private payments">
      <div className="row">
        <span className="workspaceIcon">
          <ShieldCheck />
        </span>
        <div>
          <h2>Private payments</h2>
          <small>
            {hosted
              ? "BNB Chain mainnet · Verify before delivery."
              : "Use the hosted web app for invoices and file delivery."}
          </small>
        </div>
      </div>
      <div className="buttons">
        <button className="primary" onClick={() => edit(true)}>
          <Plus /> New private invoice
        </button>
        <button onClick={orders}>Private orders</button>
      </div>
      {editing && (
        <Editor
          kind="invoice"
          privateStore={store}
          close={() => edit(false)}
          save={async (offer, merchant) => request({ offer, store: merchant })}
        />
      )}
    </section>
  );
}

export function Commerce({
  s,
  sid,
  save,
  view,
  localPay,
  manage,
  invoice,
}: {
  invoice: (draft: InvoiceDraft) => void;
  s: State;
  sid: string;
  save: (o: Offer[]) => Promise<void>;
  view: string;
  localPay: (o: Offer, ref: string) => Order;
  manage: (o: Order, status: string) => void;
}) {
  const shop = view === "Store";
  const [tab, pick] = useState(shop ? "Products" : "Invoices"),
    [edit, editor] = useState<{ kind: Kind; item?: Offer }>(),
    [share, show] = useState(""),
    [bridge, select] = useState<Offer>(),
    [preview, open] = useState(false),
    [err, fail] = useState("");
  const kind =
    tab === "Products" ? "product" : tab === "Invoices" ? "invoice" : "link";
  const offers = s.offers.filter((o) => o.kind === kind);
  const orders = s.orders.filter((o) =>
    shop ? o.kind === "product" : o.kind !== "product",
  );
  const url =
    location.href.split("#")[0] +
    "#shop/" +
    sid +
    "/" +
    (share === "store" ? "" : share);
  const actions = async (o: Offer) => {
    await save([o, ...s.offers.filter((x) => x.id !== o.id)]);
  };
  if (preview)
    return (
      <Buyer
        back={() => {
          open(false);
          show("");
        }}
        data={s}
        target={share === "store" ? "" : share}
        pay={localPay}
      />
    );
  return (
    <div className="stack">
      <div className="panel mast">
        <div>
          <span className="eyebrow">
            {shop ? "Demo storefront" : "Demo checkout"}
          </span>
          <h2>{shop ? s.store : "Payment requests"}</h2>
          <p>
            {shop
              ? s.about
              : "Try an invoice or reusable payment link with sample funds."}
          </p>
        </div>
        {shop && (
          <button onClick={() => show("store")}>
            <ExternalLink />
            View store
          </button>
        )}
      </div>
      <div className="between wrap">
        <div className="tabs">
          {(shop
            ? ["Products", "Orders"]
            : ["Invoices", "Payment links", "History"]
          ).map((t) => (
            <button
              key={t}
              className={tab === t ? "selected" : ""}
              onClick={() => pick(t)}
            >
              {t}
            </button>
          ))}
        </div>
        {!["Orders", "History"].includes(tab) && (
          <button className="primary" onClick={() => editor({ kind })}>
            <Plus />
            New {typeName[kind]}
          </button>
        )}
      </div>
      {err && <p className="error">{err}</p>}
      {["Orders", "History"].includes(tab) ? (
        <div className="panel">
          <h2>
            {tab} · {orders.length}
          </h2>
          {!orders.length && (
            <p>Sales from the demo checkout will appear here.</p>
          )}
          {orders.map((o) => (
            <div key={o.id} className="record wrap">
              <span className="grow">
                <b>{o.title}</b>
                <small>
                  #{o.id.slice(0, 8)} · {when(o.time)}
                </small>
              </span>
              <span>{money(o.price)}</span>
              <span className="chip">{o.status}</span>
              {o.status === "Awaiting delivery" && (
                <button onClick={() => manage(o, "Delivered")}>
                  Mark delivered
                </button>
              )}
              {o.status !== "Refunded" && (
                <button onClick={() => manage(o, "Refunded")}>Refund</button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <>
          {!offers.length && (
            <div className="panel center">
              <h3>Create your first {typeName[kind]}</h3>
              <p>Share a checkout link or QR code and follow payments here.</p>
            </div>
          )}
          <div className="cards">
            {offers.map((o) => {
              const paid =
                kind === "invoice" && s.orders.find((p) => p.offer === o.id);
              return (
                <section className="panel product" key={o.id}>
                  {shop && <Art item={o} />}
                  <div className="between">
                    <h3>{o.title}</h3>
                    <span className="chip">
                      {paid ? paid.status : o.active ? "Active" : "Hidden"}
                    </span>
                  </div>
                  <small>
                    {o.customer
                      ? o.customer + " · Due " + o.due
                      : o.desc || "Payment link"}
                  </small>
                  <strong>{money(o.price)} USDT</strong>
                  <div className="buttons">
                    {!paid && (
                      <>
                        <button disabled={!o.active} onClick={() => show(o.id)}>
                          <Share2 />
                          Share
                        </button>
                        <button
                          aria-label="Edit"
                          onClick={() => editor({ kind, item: o })}
                        >
                          <Edit3 />
                        </button>
                        <button
                          aria-label={o.active ? "Unpublish" : "Publish"}
                          onClick={() =>
                            actions({ ...o, active: !o.active }).catch((e) =>
                              fail(e.message),
                            )
                          }
                        >
                          {o.active ? <EyeOff /> : <Eye />}
                        </button>
                      </>
                    )}
                  </div>
                  {!paid && o.active && (
                    <button className="link" onClick={() => select(o)}>
                      <ShieldCheck />
                      Create private request
                    </button>
                  )}
                </section>
              );
            })}
          </div>
        </>
      )}
      {edit && (
        <Editor {...edit} close={() => editor(undefined)} save={actions} />
      )}
      {bridge && (
        <Modal title="Create private request" close={() => select(undefined)}>
          <div className="stack">
            <Line label="Merchant" value={s.store} />
            <Line label="Item" value={bridge.title} />
            <Line label="Price" value={money(bridge.price) + " USDT"} />
            <p>
              The live wallet creates a separate BNB Chain request for this
              price. Choose payment options in the wallet. The demo listing
              stays unchanged.
            </p>
            {bridge.file && (
              <div className="note">
                Demo files are public to link holders. This request uses manual
                delivery. To attach a private file, use New private invoice.
              </div>
            )}
            {!hosted && (
              <small>
                Use the hosted web app for invoices and file delivery.
              </small>
            )}
            <button
              className="primary"
              onClick={() =>
                invoice({
                  store: s.store,
                  offer: {
                    ...bridge,
                    image: "",
                    customer: undefined,
                    delivery: "Manual",
                    upload: undefined,
                    file: undefined,
                    filename: undefined,
                  },
                })
              }
            >
              Continue to live wallet
            </button>
          </div>
        </Modal>
      )}
      {share && (
        <Modal
          title={share === "store" ? "Storefront" : "Share checkout"}
          close={() => show("")}
        >
          {hosted && sid ? (
            <Share label="Demo checkout" url={url} />
          ) : (
            <div className="stack">
              <p>
                Checkout preview on this device. Cross-device links require the
                web service.
              </p>
              <button onClick={() => open(true)}>Preview checkout</button>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
type Catalog = Pick<State, "offers" | "store" | "about">;
export function Buyer({
  target,
  data,
  pay,
  back,
  sid,
}: {
  target?: string;
  data?: Catalog;
  pay?: (o: Offer, ref: string) => Order;
  back?: () => void;
  sid?: string;
}) {
  const [catalog, set] = useState(data),
    [chosen, choose] = useState(target),
    [err, fail] = useState(""),
    [receipt, done] = useState<{ order: Order; file?: string }>(),
    [busy, wait] = useState(false);
  const refKey = "cart:" + sid + ":" + chosen;
  useEffect(() => {
    if (sid)
      api("shop/" + sid + "?offer=" + encodeURIComponent(target || ""))
        .then(set)
        .catch((e) => fail(e.message));
  }, [sid, target]);
  const o = catalog?.offers.find((o) => o.id === chosen && o.active);
  async function checkout(item: Offer) {
    wait(true);
    fail("");
    const key = sessionStorage.getItem(refKey) || id();
    sessionStorage.setItem(refKey, key);
    try {
      done(
        pay
          ? { order: pay(item, key), file: item.file }
          : await api("shop/" + sid, {
              offer: item.id,
              id: key,
              price: item.price,
            }),
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function reset() {
    sessionStorage.removeItem(refKey);
    done(undefined);
    choose("");
    fail("");
  }
  return (
    <main className="buyer stack">
      <div className="between">
        <Logo />
        <span className="chip">Demo store</span>
      </div>
      {back && (
        <button
          onClick={() => {
            reset();
            back();
          }}
        >
          <ArrowLeft />
          Back to dashboard
        </button>
      )}
      {err && <p className="error">{err}</p>}
      {!catalog && !err && <p>Opening store…</p>}
      {catalog && (
        <>
          <h1>{catalog.store}</h1>
          {receipt ? (
            <div className="panel stack">
              <div className="success">
                <Check />
              </div>
              <h2>Demo payment complete</h2>
              <Line label="Order" value={"#" + receipt.order.id.slice(0, 8)} />
              <Line label="Item" value={receipt.order.title} />
              <Line label="Paid" value={money(receipt.order.price) + " USDT"} />
              <Line label="Status" value={receipt.order.status} />
              {receipt.file && (
                <a
                  className="primary button"
                  download={o?.filename || "asset"}
                  href={receipt.file}
                >
                  <Download />
                  Download file
                </a>
              )}
              <p>No funds moved. Keep your order number for support.</p>
              <button onClick={reset}>Back to store</button>
            </div>
          ) : o ? (
            <section className="panel stack">
              {o.kind === "product" && <Art item={o} />}
              <h2>{o.title}</h2>
              <p>{o.desc}</p>
              <Line label="Price" value={money(o.price) + " USDT"} />
              <Line label="Network" value="BNB Chain · Demo" />
              {o.kind === "product" && (
                <Line label="Delivery" value={o.delivery} />
              )}
              <div className="note">
                <ShieldCheck />
                Simulation only. No wallet required. No assets move.
              </div>
              <button
                className="primary"
                disabled={busy}
                onClick={() => checkout(o)}
              >
                Simulate payment · {money(o.price)}
              </button>
              <button onClick={reset}>Back to store</button>
            </section>
          ) : chosen ? (
            <p>Listing unavailable.</p>
          ) : (
            <>
              <p>{catalog.about}</p>
              {catalog.offers
                .filter((i) => i.kind === "product" && i.active)
                .map((i) => (
                  <button
                    className="panel record"
                    key={i.id}
                    onClick={() => choose(i.id)}
                  >
                    <Art item={i} />
                    <span className="grow">{i.title}</span>
                    {money(i.price)}
                  </button>
                ))}
            </>
          )}
        </>
      )}
    </main>
  );
}
