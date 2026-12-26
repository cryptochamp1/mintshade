import { Picker, options } from "./ProductEditor";
import { labels, type Product } from "./products";
import { useState } from "react";
import {
  ArrowUpRight,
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
    "Sync orders to verify payment. Downloads, keys and links unlock after verification. Confirm services and shipping yourself.",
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
      (delivery === "all" ||
        (link.product ?? (link.file ? "digital" : "service")) === delivery) &&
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
          <div className="catalog-bar">
            <h2>What are you selling?</h2>
            <button disabled={busy} onClick={() => write(true)}>
              <Sparkles /> Store writer
            </button>
          </div>
          <p>
            Choose a product type. Your first checkout saves it to your catalog.
          </p>
          <Picker
            select={(product) => {
              if (!busy) compose({ kind: "product", product });
            }}
          />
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
              {(Object.keys(labels) as Product[]).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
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
            const o = sale.invoice!.offer;
            const desc = o.desc;
            const kind = link.product ?? (link.file ? "digital" : "service");
            const Icon = options[kind][0];
            return (
              <article key={key} className="catalog-item">
                <div className="catalog-info">
                  <span className="catalog-symbol">
                    <Icon />
                  </span>
                  <div>
                    <h3>{link.title}</h3>
                    <small>
                      {link.store} · {labels[kind]}
                      {kind === "license" &&
                        " · " +
                          Math.max(
                            0,
                            (o.codes?.length || 0) -
                              1 +
                              items.filter((x) => x.status === "Canceled")
                                .length,
                          ) +
                          " keys left"}
                      {kind === "physical" &&
                        " · " +
                          Math.max(
                            0,
                            (o.stock || 0) -
                              items.filter((x) => x.status !== "Canceled")
                                .length,
                          ) +
                          " left"}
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
