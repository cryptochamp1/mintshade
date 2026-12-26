import { useState } from "react";
import {
  ArrowUpRight,
  FileLock2,
  HandCoins,
  Link2,
  Package,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
} from "lucide-react";
import type { Props, Row } from "./MerchantDesk";
import { CopyBox, Modal } from "./ui";
import { StoreTool } from "./Copilot";
import "./catalog.css";

function Parcel() {
  return (
    <svg
      className="catalog-parcel"
      viewBox="0 0 240 168"
      fill="none"
      stroke="#11684f"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <ellipse cx="120" cy="146" rx="77" ry="8" fill="#e8f7ef" stroke="none" />
      <path
        d="M48 122C6 119 21 83 68 62M172 45c56 0 59 37 22 47"
        stroke="#68b89e"
        strokeDasharray="2 6"
      />
      <path d="M68 84 50 62l53-19 17 21 17-21 53 19-18 22" fill="#e2faf0" />
      <path d="m68 84 52-20 52 20v46l-52 21-52-21Z" fill="#48c799" />
      <path d="M120 64v43" />
      <g transform="rotate(9 122 63)">
        <rect x="94" y="22" width="58" height="83" rx="6" fill="#a2efd2" />
        <rect x="88" y="18" width="58" height="83" rx="6" fill="white" />
        <path d="M98 33h36m-36 8h19" />
        <path
          d="M116 48q7 5 15 6v7q0 13-15 19-15-6-15-19v-7q8-1 15-6Z"
          fill="#007956"
        />
        <path d="m109 63 5 5 9-10" stroke="white" strokeWidth="2.5" />
      </g>
      <path d="M68 84 120 104v47l-52-21Z" fill="#b7f5de" />
      <path d="m120 104 52-20v46l-52 21Z" fill="#70ddb2" />
      <path
        d="m68 84 52 20-14 19-54-20ZM120 104l52-20 18 19-53 20Z"
        fill="#effff8"
      />
      <path d="m80 123 13 5m-13 1 8 3" />
      <path
        d="M65 21q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11Zm131 94q0 8 8 8-8 1-8 9-1-8-8-9 7 0 8-8Z"
        fill="#62e4b0"
      />
      <path d="M172 20v9m-4-5h8M33 59v8m-4-4h8" stroke="#45b691" />
    </svg>
  );
}

const steps = [
  [
    Tag,
    "Set your price",
    "Set a USDT price. Choose payment options when you issue a checkout.",
  ],
  [
    Link2,
    "Share one link per sale",
    "Back up the request, then send the checkout link directly to your buyer.",
  ],
  [
    ShieldCheck,
    "Verify and deliver",
    "Sync orders to verify payment. Files unlock automatically, or you can confirm manual delivery.",
  ],
] as const;

export function Products({
  rows,
  compose,
  repeat,
  busy,
  hide,
  go,
}: Props & { rows: Row[] }) {
  const [text, search] = useState("");
  const [delivery, filter] = useState("all");
  const [writing, write] = useState(false);

  // Orders arrive newest first. Reuse only the latest version of each product.
  const catalog = new Map<string, Row[]>();
  for (const row of rows) {
    const product = row.sale.invoice?.offer;
    if (product?.kind !== "product") continue;
    const list = catalog.get(product.id) || [];
    list.push(row);
    catalog.set(product.id, list);
  }
  const query = text.trim().toLowerCase();
  const results = [...catalog.entries()].filter(
    ([, [{ link }]]) =>
      (delivery === "all" || (link.file ? "file" : "manual") === delivery) &&
      (link.title.toLowerCase().includes(query) ||
        link.store.toLowerCase().includes(query)),
  );
  const actions = (
    <div className="catalog-actions">
      <button
        className="primary"
        disabled={busy}
        onClick={() => compose({ kind: "product" })}
      >
        <Plus /> New private product
      </button>
      <button disabled={busy} onClick={() => write(true)}>
        <Sparkles /> Store writer
      </button>
    </div>
  );

  return (
    <section className="catalog" aria-label="Product catalog">
      {catalog.size === 0 ? (
        <>
          <div className="catalog-start">
            <Parcel />
            <h2>Create your first product</h2>
            <p>
              Sell a file or a service with a private checkout. Your first
              payment request saves the product here for next time.
            </p>
            {actions}
          </div>
          <ol className="catalog-steps">
            {steps.map(([Icon, title, body]) => (
              <li key={title}>
                <span className="catalog-symbol">
                  <Icon />
                </span>
                <div>
                  <b>{title}</b>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <div className="catalog-bar">
            <h2>
              Your catalog <span>{catalog.size}</span>
            </h2>
            {actions}
          </div>
          <p>
            Choose a product to create a fresh link for each buyer. Descriptions
            stay in your encrypted records unless you share them separately.
          </p>
          <div className="catalog-tools">
            <label className="search">
              <Search aria-hidden="true" />
              <input
                type="search"
                autoComplete="off"
                aria-label="Search products"
                placeholder="Search by product or store"
                value={text}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            <select
              aria-label="Filter by delivery"
              value={delivery}
              onChange={(e) => filter(e.target.value)}
            >
              <option value="all">All delivery types</option>
              <option value="file">Encrypted file</option>
              <option value="manual">Manual fulfillment</option>
            </select>
            <button disabled={busy} onClick={() => go("Orders")}>
              Review orders <ArrowUpRight />
            </button>
          </div>
          {!results.length && (
            <div className="catalog-none">
              <Package />
              <b role="status">No matching products</b>
              <button
                onClick={() => {
                  search("");
                  filter("all");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
          {results.map(([key, items]) => {
            const { link, sale } = items[0];
            const desc = sale.invoice?.offer.desc;
            return (
              <article key={key} className="catalog-item">
                <div className="catalog-info">
                  <span className="catalog-symbol">
                    {link.file ? <FileLock2 /> : <HandCoins />}
                  </span>
                  <div>
                    <h3>{link.title}</h3>
                    <small>
                      {link.store} ·{" "}
                      {link.file ? "Encrypted file" : "Manual fulfillment"}
                    </small>
                  </div>
                </div>
                <div className="catalog-price">
                  <b>{hide ? "••••" : link.price + " USDT"}</b>
                  <small>
                    {items.filter((x) => x.verified).length} of {items.length}{" "}
                    collected
                  </small>
                </div>
                <button
                  className="catalog-checkout"
                  disabled={busy}
                  onClick={() => repeat(sale)}
                >
                  <Link2 /> New checkout
                </button>
                {desc && !hide && (
                  <details>
                    <summary>Product copy</summary>
                    <p>{desc}</p>
                    <CopyBox label="Copy description" value={desc} />
                  </details>
                )}
              </article>
            );
          })}
        </>
      )}
      {writing && (
        <Modal title="Store writer" close={() => write(false)}>
          <div className="ms-assist">
            <StoreTool
              onApply={(draft) => {
                write(false);
                compose({ kind: "product", draft });
              }}
            />
          </div>
        </Modal>
      )}
    </section>
  );
}
