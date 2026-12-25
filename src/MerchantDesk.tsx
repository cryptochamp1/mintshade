import { useEffect, useState } from "react";
import { parseUnits } from "viem";
import {
  ArrowUpRight,
  Download,
  Plus,
  ShieldCheck,
  Users,
  CalendarDays,
  RefreshCw,
} from "lucide-react";
import { Field, Line, CopyBox } from "./ui";
import { type Composition } from "./commerce";
import { type Sale, type Status, parseLink, shareURL } from "./settlement";
import { Team } from "./Team";
import { id, qty, when } from "./model";
import {
  type Book,
  type Contact,
  type Payout,
  type Schedule,
  queue,
  transition,
  paidOut,
  unitsText,
  localDay,
  checkAddress,
  checkAmount,
  csv,
} from "./business";
import { readShareMetrics } from "./pool";

export const desk = [
  "Business",
  "Products",
  "Customers",
  "Payroll",
  "Reports",
  "Treasury",
  "Team & API",
];
type Props = {
  page: string;
  book: Book;
  save: (fn: (b: Book) => Book) => Promise<void>;
  sales: Sale[];
  states: Record<string, Status>;
  busy: boolean;
  go: (name: string) => void;
  compose: (x: Composition) => void;
  prepare: (p: Payout) => void;
  repeat: (sale: Sale) => void;
  refund?: Sale;
  closeRefund: () => void;
  balance: bigint;
  sync: () => void;
  hide: boolean;
};
type Row = {
  sale: Sale;
  link: ReturnType<typeof parseLink>;
  status: string;
  time: number;
  verified: boolean;
};
function useAction() {
  const [error, fail] = useState(""),
    [loading, wait] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    if (loading) return;
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  return {
    run,
    loading,
    alert: error ? (
      <div role="alert" className="error">
        {error}
      </div>
    ) : null,
  };
}
const due = (book: Book) =>
  book.schedules.filter((s) => !s.paused && s.next <= localDay());
const mask = (hide: boolean, v: string) => (hide ? "••••" : v);
export function Business(props: Props) {
  const { book, save, page, sales, states, compose, busy, go, hide } = props;
  const rows = sales.map((sale) => {
    const link = parseLink(sale.fragment),
      s = states[sale.code];
    const status = !sale.backedUp
      ? "Draft"
      : s?.canceled
        ? "Canceled"
        : s?.status || "Unchecked";
    return {
      sale,
      link,
      status,
      time: s?.updatedAt ?? sale.createdAt,
      verified: status === "Verified" || status === "Delivered",
    };
  });
  const customers = book.contacts.filter((c) => !c.archived);
  const pending = rows.filter((r) =>
    ["Reserved", "Submitted", "Verified"].includes(r.status),
  );
  const reminders = due(book);
  const [store, rename] = useState(book.store);
  const { run, alert, loading } = useAction();
  const needs = rows.filter(
    (r) => r.status === "Expired" || states[r.sale.code]?.requested,
  );
  const count = rows.filter((x) => x.status === "Unchecked").length;
  return (
    <div className="stack business">
      <div className="between wrap">
        <h2>{page === "Business" ? "Business overview" : page}</h2>
        <button type="button" disabled={busy} onClick={props.sync}>
          <RefreshCw /> Refresh records
        </button>
      </div>
      <div className="tabs business-menu">
        {desk
          .filter((n) => n !== page)
          .map((n) => (
            <button key={n} disabled={busy} onClick={() => go(n)}>
              {n}
            </button>
          ))}
      </div>
      {count > 0 && (
        <small role="status">
          {count} order status {count === 1 ? "is" : "updates are"} unavailable.
          Unchecked orders are excluded from collected totals.
        </small>
      )}
      {page === "Business" && (
        <>
          <div className="dashboard-overview">
            <button onClick={() => go("Reports")}>
              <small>Collected invoices</small>
              <b>
                {mask(
                  hide,
                  qty(
                    rows
                      .filter((x) => x.verified)
                      .reduce((n, r) => n + Number(r.link.price || 0), 0),
                  ) + " USDT",
                )}
              </b>
            </button>
            <button onClick={() => go("Orders")}>
              <small>Verify or deliver</small>
              <b>{pending.length} orders</b>
            </button>
            <button onClick={() => go("Customers")}>
              <small>Recurring invoices due</small>
              <b>{reminders.length} drafts</b>
            </button>
          </div>
          <div className="buttons">
            <button
              className="primary"
              onClick={() => compose({ kind: "invoice" })}
            >
              <Plus /> New private invoice
            </button>
            <button onClick={() => compose({ kind: "product" })}>
              Product checkout
            </button>
            <button onClick={() => go("Copilot")}>Draft with Copilot</button>
          </div>
          <div className="biz-card stack">
            <h3>Needs attention</h3>
            <button onClick={() => go("Orders")}>
              Open private orders · {pending.length} pending · {needs.length} to
              refresh
            </button>
            {book.payouts.some(
              (p) => p.state === "Queued" || p.state === "Review required",
            ) && (
              <button onClick={() => go("Payroll")}>
                Review pending payouts
              </button>
            )}
            {reminders.map((s) => (
              <button key={s.id} onClick={() => go("Customers")}>
                {s.title} · {s.next}
              </button>
            ))}
            <small>
              Sync in Orders to discover incoming transfers and verify delivery.
              Dashboard totals use invoice prices before refunds, fees and
              changes in share value.
            </small>
          </div>
          <form
            className="stack biz-card"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => save((b) => ({ ...b, store: store.trim() })));
            }}
          >
            <Field name="Merchant display name">
              <input
                maxLength={64}
                value={store}
                onChange={(e) => rename(e.target.value)}
                placeholder="Shown on new invoices"
              />
            </Field>
            <button disabled={loading || store.trim() === book.store}>
              Save merchant name
            </button>
            {alert}
            <small>
              Saved on this device, encrypted with wallet-derived keys. Export a
              fresh recovery backup after changes.
            </small>
          </form>
        </>
      )}
      {page === "Products" && <Products {...props} rows={rows} />}
      {page === "Customers" && (
        <Customers {...props} rows={rows} customers={customers} />
      )}
      {page === "Payroll" && <Payouts {...props} customers={customers} />}
      {page === "Reports" && <Reports {...props} rows={rows} />}
      {page === "Treasury" && <Treasury {...props} />}
      {page === "Team & API" && (
        <Team
          hide={hide}
          workspace={book.workspace}
          save={(workspace) => save((b) => ({ ...b, workspace }))}
          events={rows
            .filter((r) => !["Unchecked", "Draft"].includes(r.status))
            .map((r) => ({ id: r.sale.code, time: r.time, status: r.status }))}
          onDraft={(draft) => compose({ kind: "invoice", draft })}
        />
      )}
    </div>
  );
}
const blank = { id: "", name: "", contact: "", address: "" };
function Customers({
  book,
  save,
  compose,
  go,
  rows,
  customers,
  hide,
}: Props & { rows: Row[]; customers: Contact[] }) {
  const [contact, edit] = useState<Contact>(blank),
    [selected, choose] = useState(customers[0]?.id || "");
  const c = customers.find((x) => x.id === selected);
  const [term, filter] = useState("");
  const { run, alert, loading } = useAction();
  const related = rows.filter(
    (r) => r.sale.invoice?.offer.customerId === selected,
  );
  return (
    <>
      <div className="note">
        <ShieldCheck />
        Only you can read these contacts on this device. Names and emails stay
        out of invoice links. Never store wallet secrets.
      </div>
      <Field name="Search customers">
        <input
          value={term}
          onChange={(e) => filter(e.target.value)}
          type="search"
        />
      </Field>
      <div className="buttons wrap">
        {customers
          .filter((x) =>
            (x.name + " " + x.contact)
              .toLowerCase()
              .includes(term.trim().toLowerCase()),
          )
          .map((x) => (
            <button
              key={x.id}
              className={c === x ? "primary" : ""}
              onClick={() => choose(x.id)}
            >
              {x.name}
            </button>
          ))}
      </div>
      <details className="biz-card" open={!customers.length || !!contact.id}>
        <summary>
          <Users /> {contact.id ? "Edit customer" : "New customer"}
        </summary>
        <form
          className="stack"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              if (!contact.name.trim()) throw Error("Enter a customer name.");
              if (contact.address) checkAddress(contact.address);
              const next = {
                ...contact,
                id: contact.id || id(),
                name: contact.name.trim(),
              };
              await save((b) => ({
                ...b,
                contacts: [next, ...b.contacts.filter((x) => x.id !== next.id)],
              }));
              choose(next.id);
              edit(blank);
              filter("");
            });
          }}
        >
          <Field name="Name or alias">
            <input
              required
              maxLength={72}
              value={contact.name}
              onChange={(e) => edit({ ...contact, name: e.target.value })}
            />
          </Field>
          <Field name="Contact email (optional)">
            <input
              type="email"
              maxLength={180}
              value={contact.contact}
              onChange={(e) =>
                edit({ ...contact, contact: e.target.value.trim() })
              }
            />
          </Field>
          <Field name="Registered payout address (optional)">
            <input
              placeholder="0x…"
              value={contact.address}
              onChange={(e) =>
                edit({ ...contact, address: e.target.value.trim() })
              }
            />
          </Field>
          <button className="primary" disabled={loading}>
            Save customer
          </button>
          {contact.id && (
            <button type="button" onClick={() => edit(blank)}>
              Discard changes
            </button>
          )}
        </form>
      </details>
      {alert}
      {c && (
        <div className="stack biz-card">
          <h3>{c.name}</h3>
          <small>
            {c.contact} {c.address}
          </small>
          <div className="buttons wrap">
            <button onClick={() => edit(c)}>Edit</button>
            <button
              className="primary"
              onClick={() => compose({ kind: "invoice", customerId: c.id })}
            >
              Invoice customer
            </button>
            <button
              disabled={loading}
              onClick={() =>
                run(async () => {
                  if (
                    book.schedules.some(
                      (s) => !s.paused && s.customerId === c.id,
                    )
                  )
                    throw Error("Pause active schedules before archiving.");
                  await save((b) => ({
                    ...b,
                    contacts: b.contacts.map((x) =>
                      x.id === c.id ? { ...x, archived: true } : x,
                    ),
                  }));
                  edit(blank);
                  choose("");
                })
              }
            >
              Archive
            </button>
          </div>
          <ScheduleEditor key={c.id} customer={c} save={save} />
          <h3>Invoice history</h3>
          {!related.length && <small>No linked invoices yet.</small>}
          {related.map(({ sale, link, status }) => (
            <div className="stack biz-row" key={sale.code}>
              <Line
                label={link.title + " · " + status}
                value={mask(hide, link.price + " USDT")}
              />
              {sale.invoice?.offer.internalNote && (
                <small>Merchant note · {sale.invoice.offer.internalNote}</small>
              )}
              {(status === "Open" || status === "Expired") && (
                <>
                  <small>
                    Copy this reminder privately to the intended recipient only.
                  </small>
                  <CopyBox
                    label="Copy reminder"
                    value={
                      "Your private invoice" +
                      (link.due ? " is due " + link.due : " is available") +
                      ". " +
                      shareURL(sale)
                    }
                  />
                </>
              )}
            </div>
          ))}
          <button onClick={() => go("Orders")}>Review all orders</button>
        </div>
      )}
      {book.contacts.some((c) => c.archived) && (
        <details>
          <summary>Archived contacts</summary>
          {book.contacts
            .filter((c) => c.archived)
            .map((x) => (
              <button
                key={x.id}
                onClick={() =>
                  run(async () => {
                    await save((b) => ({
                      ...b,
                      contacts: b.contacts.map((k) =>
                        k.id === x.id ? { ...k, archived: false } : k,
                      ),
                    }));
                    choose(x.id);
                  })
                }
              >
                Restore {x.name}
              </button>
            ))}
        </details>
      )}
      <h3>Recurring invoices</h3>
      <small>
        Receive a generic reminder while your wallet is open. Each occurrence
        creates a draft for review. Approving a new request advances the
        schedule. No automatic debits.
      </small>
      <button
        disabled={loading}
        onClick={() =>
          run(async () => {
            if (
              !book.reminders &&
              (!("Notification" in window) ||
                (await Notification.requestPermission()) !== "granted")
            )
              throw Error(
                "Allow notifications in your browser to receive reminders. In-app reminders remain active.",
              );
            await save((b) => ({ ...b, reminders: !b.reminders }));
          })
        }
      >
        {book.reminders ? "Disable" : "Enable"} billing reminders
      </button>
      {book.schedules.map((s) => (
        <div className="biz-card stack" key={s.id}>
          <Line
            label={
              s.title +
              " · " +
              book.contacts.find((c) => c.id === s.customerId)?.name
            }
            value={mask(hide, s.price.toFixed(2) + " USDT")}
          />
          <small>
            {s.period} ·{" "}
            {s.paused
              ? "Paused"
              : s.next <= localDay()
                ? "Due now"
                : "Next invoice"}{" "}
            · {s.next}
          </small>
          <div className="buttons">
            <button
              disabled={
                loading || !customers.some((c) => c.id === s.customerId)
              }
              onClick={() =>
                run(() =>
                  save((b) => ({
                    ...b,
                    schedules: b.schedules.map((x) =>
                      x.id === s.id ? { ...x, paused: !x.paused } : x,
                    ),
                  })),
                )
              }
            >
              {s.paused ? "Resume" : "Pause"}
            </button>
            {!s.paused && s.next <= localDay() && (
              <button
                className="primary"
                onClick={() =>
                  compose({
                    kind: "invoice",
                    customerId: s.customerId,
                    scheduleId: s.id + "." + s.next,
                    draft: { title: s.title, price: s.price },
                  })
                }
              >
                Review due invoice
              </button>
            )}
          </div>
        </div>
      ))}
    </>
  );
}
function ScheduleEditor({
  customer,
  save,
}: {
  customer: Contact;
  save: Props["save"];
}) {
  const { run, alert, loading } = useAction();
  return (
    <details>
      <summary>
        <CalendarDays /> Set up recurring invoice
      </summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget,
            data = new FormData(form),
            next = String(data.get("next"));
          run(async () => {
            const entry: Schedule = {
              id: id(),
              customerId: customer.id,
              title: String(data.get("title")).trim(),
              price: Number(data.get("price")),
              next,
              period: data.get("period") as Schedule["period"],
              anchor: Number(next.slice(-2)),
            };
            if (!entry.title || entry.price <= 0)
              throw Error("Add a valid title and price.");
            await save((b) => ({ ...b, schedules: [entry, ...b.schedules] }));
            form.reset();
          });
        }}
      >
        <Field name="Recurring title">
          <input required maxLength={72} name="title" />
        </Field>
        <Field name="Recurring price (USDT)">
          <input
            required
            type="number"
            step=".01"
            min=".01"
            max="10000000"
            name="price"
          />
        </Field>
        <Field name="First issue date">
          <input type="date" name="next" required defaultValue={localDay()} />
        </Field>
        <Field name="Frequency">
          <select name="period">
            <option>Monthly</option>
            <option>Weekly</option>
            <option>Quarterly</option>
          </select>
        </Field>
        <button disabled={loading}>Save schedule</button>
        {alert}
      </form>
    </details>
  );
}
function Payouts({
  book,
  save,
  go,
  busy,
  refund,
  closeRefund,
  prepare,
  customers,
  hide,
}: Props & { customers: Contact[] }) {
  const { run, alert, loading } = useAction();
  const [ref, reference] = useState("Payroll " + localDay().slice(0, 7));
  const [amounts, change] = useState<Record<string, string>>({});
  const [token, pick] = useState<Payout["token"]>("ppUSDT");
  const list = customers.filter((c) => c.address);
  const link = refund && parseLink(refund.fragment);
  const remaining = link
    ? BigInt(link.request.amount) - paidOut(book.payouts, link.code)
    : 0n;
  const [address, to] = useState(""),
    [value, amount] = useState("");
  const locked = busy || loading;
  const pending = book.payouts.filter(
    (p) => p.state === "Queued" || p.state === "Review required",
  );
  const eligible = list.filter((x) => amounts[x.id]);
  return (
    <>
      {link ? (
        <form
          className="stack biz-card"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              await save((b) =>
                queue(
                  b,
                  [
                    {
                      kind: "Refund",
                      ref: link.code,
                      address,
                      name: link.title,
                      amount: value,
                      token: link.token,
                    },
                  ],
                  BigInt(link.request.amount),
                ),
              );
              closeRefund();
            });
          }}
        >
          <h3>Private refund · {link.title}</h3>
          <Line
            label="Remaining before fees"
            value={unitsText(remaining) + " " + link.token}
          />
          <p>
            Refunds are new private transfers in the original asset. The
            original sender stays shielded. Confirm the intended recipient
            separately with the buyer. Delivery access cannot be revoked.
          </p>
          <Field name="Verified refund address">
            <input
              autoComplete="off"
              placeholder="0x…"
              required
              value={address}
              onChange={(e) => to(e.target.value.trim())}
            />
          </Field>
          <Field name={"Refund amount (" + link.token + ")"}>
            <input
              required
              inputMode="decimal"
              value={value}
              onChange={(e) => amount(e.target.value)}
            />
          </Field>
          <button type="button" onClick={() => amount(unitsText(remaining))}>
            Use remaining amount
          </button>
          <label className="checkrow">
            <input required type="checkbox" />I confirmed this registered
            address independently.
          </label>
          <button disabled={locked || remaining <= 0n} className="primary">
            Queue refund
          </button>
          <button type="button" onClick={closeRefund}>
            Cancel refund
          </button>
        </form>
      ) : (
        <>
          <p>
            Enter amounts for each registered recipient. Confirm transfers
            individually. Each recipient needs one eligible note covering their
            amount and the relay fee.
          </p>
          <button onClick={() => go("Customers")}>
            Manage payout contacts
          </button>
          {list.length > 0 && (
            <form
              className="stack biz-card"
              onSubmit={(e) => {
                e.preventDefault();
                run(async () => {
                  if (!ref.trim()) throw Error("Name this pay run.");
                  await save((b) =>
                    queue(
                      b,
                      eligible.map((c) => ({
                        address: c.address,
                        amount: amounts[c.id],
                        kind: "Payroll",
                        name: c.name,
                        ref: ref.trim(),
                        token,
                      })),
                    ),
                  );
                  change({});
                });
              }}
            >
              <Field name="Pay run reference">
                <input
                  required
                  maxLength={64}
                  value={ref}
                  onChange={(e) => reference(e.target.value)}
                />
              </Field>
              <Field name="Payout asset">
                <select
                  value={token}
                  onChange={(e) => {
                    pick(e.target.value as Payout["token"]);
                    change({});
                  }}
                >
                  <option>ppUSDT</option>
                  <option>BNB</option>
                </select>
              </Field>
              {list.map((c) => (
                <div key={c.id}>
                  <Field name={c.name + " · " + token}>
                    <input
                      inputMode="decimal"
                      placeholder="Leave blank to skip"
                      value={amounts[c.id] || ""}
                      onChange={(e) =>
                        change({ ...amounts, [c.id]: e.target.value })
                      }
                    />
                  </Field>
                  <small>{c.address}</small>
                </div>
              ))}
              <Line
                label={eligible.length + " selected · before fees"}
                value={(() => {
                  try {
                    return (
                      unitsText(
                        eligible.reduce(
                          (n, c) => n + checkAmount(amounts[c.id]),
                          0n,
                        ),
                      ) +
                      " " +
                      token
                    );
                  } catch {
                    return "Check amounts";
                  }
                })()}
              />
              <button disabled={locked || !eligible.length} className="primary">
                Queue payroll
              </button>
            </form>
          )}
          <small>
            For refunds, choose a paid order in Orders. Avoid parallel payouts
            on multiple devices. This queue is local to this wallet and browser.
          </small>
        </>
      )}
      {alert}
      <h3>Pending payouts · {pending.length}</h3>
      {pending.map((p) => (
        <div className="stack biz-card" key={p.id}>
          <Line
            label={p.kind + " · " + p.name}
            value={mask(hide, p.amount + " " + p.token)}
          />
          <small>
            {p.ref} · {p.state}
          </small>
          <small>{p.address}</small>
          {p.state === "Queued" ? (
            <div className="buttons">
              <button
                className="primary"
                disabled={locked}
                onClick={() => prepare(p)}
              >
                Review transfer
              </button>
              <button
                disabled={locked}
                onClick={() =>
                  run(() =>
                    save((b) => transition(b, p.id, "Queued", "Canceled")),
                  )
                }
              >
                Cancel payout
              </button>
            </div>
          ) : (
            <div className="note">
              Submission or recovery needs review. Sync your wallet, check with
              the recipient and reconcile the transaction before any new
              transfer. Retries are locked.
            </div>
          )}
        </div>
      ))}
      <button onClick={() => go("Reports")}>View payout history</button>
    </>
  );
}
function Reports({ rows, book, hide, go }: Props & { rows: Row[] }) {
  const [month, filter] = useState("");
  const include = (time: number) =>
    !month || localDay(new Date(time)).startsWith(month);
  const captured = rows.filter((x) => x.verified && include(x.time));
  const payouts = book.payouts.filter((p) => include(p.time));
  const sales = rows.filter((r) => include(r.time));
  const lines = [
    ...sales.map((r) => ({
      kind: "Order",
      ref: r.sale.code,
      token: r.link.token,
      value: r.link.amount,
      status: r.status,
      time: r.time,
      usdt: r.link.price || "",
    })),
    ...payouts.map((p) => ({
      kind: p.kind,
      ref: p.id,
      token: p.token,
      value: p.amount,
      status: p.state,
      time: p.time,
      usdt: "",
    })),
  ].sort((a, b) => b.time - a.time);
  function download() {
    const text = csv([
      [
        "Updated (UTC)",
        "Type",
        "Reference",
        "Asset",
        "Quantity",
        "Status",
        "Invoice price (USDT)",
      ],
      ...lines.map((l) => [
        new Date(l.time).toISOString(),
        l.kind,
        l.ref,
        l.token,
        l.value,
        l.status,
        l.usdt,
      ]),
    ]);
    const a = document.createElement("a");
    a.download = "mintshade-ledger-" + (month || "all") + ".csv";
    a.href = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <div className="stack biz-report">
      <h3>Merchant statement · {month || "All months"}</h3>
      <Field name="Last updated in">
        <input
          type="month"
          value={month}
          onChange={(e) => filter(e.target.value)}
        />
      </Field>
      <small>
        Order and payout activity by last status update in local time. Excludes
        network fees, standalone wallet operations and yield. Open orders and
        queued payouts do not affect net flows.
      </small>
      <Line
        label="Collected at invoice prices"
        value={mask(
          hide,
          qty(captured.reduce((n, x) => n + Number(x.link.price || 0), 0)) +
            " USDT",
        )}
      />
      {(["ppUSDT", "BNB"] as const).map((token) => {
        const incoming = captured
          .filter((r) => r.link.token === token)
          .reduce((n, r) => n + BigInt(r.link.request.amount), 0n);
        const outgoing = (kind: string) =>
          payouts
            .filter(
              (p) =>
                p.state === "Confirmed" && p.kind === kind && p.token === token,
            )
            .reduce((n, p) => n + checkAmount(p.amount), 0n);
        const refunds = outgoing("Refund"),
          payroll = outgoing("Payroll");
        return (
          <div key={token} className="biz-card stack">
            <h3>{token}</h3>
            {Object.entries({
              Received: incoming,
              Refunds: refunds,
              Payroll: payroll,
              "Net flow": incoming - refunds - payroll,
            }).map(([label, n]) => (
              <Line
                key={label}
                label={label}
                value={mask(hide, unitsText(n))}
              />
            ))}
          </div>
        );
      })}
      <div className="buttons">
        <button disabled={!lines.length || hide} onClick={download}>
          <Download /> Export CSV
        </button>
        <button disabled={hide} onClick={() => window.print()}>
          Print / PDF
        </button>
      </div>
      <small>
        Exports contain amounts and references in plain text. Keep them private.{" "}
        {hide && "Turn off balance masking to export."}
      </small>
      {lines.map((l) => (
        <div key={l.ref} className="biz-row">
          <Line
            label={l.kind + " · " + l.status}
            value={mask(hide, l.value + " " + l.token)}
          />
          <small>
            {when(l.time)} · {l.ref.slice(0, 8)}
          </small>
          {payouts.find((p) => p.id === l.ref)?.hash && (
            <a
              target="_blank"
              rel="noreferrer"
              href={
                "https://bscscan.com/tx/" +
                payouts.find((p) => p.id === l.ref)?.hash
              }
            >
              Transaction <ArrowUpRight />
            </a>
          )}
        </div>
      ))}
      <button onClick={() => go("Orders")}>Open orders and receipts</button>
    </div>
  );
}
export function Rate({ balance, hide }: { balance: bigint; hide: boolean }) {
  const [metrics, update] =
    useState<Awaited<ReturnType<typeof readShareMetrics>>>();
  const { run, alert, loading } = useAction();
  const get = () =>
    run(async () => {
      update(undefined);
      update(await readShareMetrics());
    });
  useEffect(() => {
    get();
  }, []);
  return (
    <div className="biz-card stack">
      <div className="between wrap">
        <h3>USDT yield · Aave v3</h3>
        <button disabled={loading} onClick={get}>
          <RefreshCw />
          {loading ? "Reading rates" : "Refresh rate"}
        </button>
      </div>
      {alert}
      {metrics && (
        <>
          <Line
            label="Variable APY estimate"
            value={
              metrics.apyPercent === null
                ? "Unavailable"
                : metrics.apyPercent.toFixed(2) + "%"
            }
          />
          <Line label="USDT per ppUSDT" value={metrics.usdtPerShare} />
          <Line
            label="Active shares"
            value={mask(hide, unitsText(balance) + " ppUSDT")}
          />
          <Line
            label="Estimated redemption"
            value={mask(
              hide,
              qty(Number(unitsText(balance)) * Number(metrics.usdtPerShare)) +
                " USDT",
            )}
          />
          <small>
            Block {metrics.block} ·{" "}
            {new Date(metrics.observedAt).toLocaleString()} · Variable yield
            after wrapper fee. Gas and slippage may reduce proceeds.
          </small>
        </>
      )}
    </div>
  );
}
function Treasury({ book, save, go, balance, hide }: Props) {
  const [reserve, set] = useState(book.reserve);
  const { run, alert, loading } = useAction();
  const outgoing = book.payouts
    .filter(
      (p) =>
        p.token === "ppUSDT" &&
        (p.state === "Queued" || p.state === "Review required"),
    )
    .reduce((n, p) => n + checkAmount(p.amount), 0n);
  const available = balance - outgoing - parseUnits(book.reserve, 18);
  return (
    <>
      <Rate balance={balance} hide={hide} />
      <div className="stack biz-card">
        <h3>Liquidity plan</h3>
        <Line
          label="Pending or unresolved payouts"
          value={mask(hide, unitsText(outgoing) + " ppUSDT")}
        />
        <Line
          label={
            available < 0n ? "Reserve shortfall" : "Above target before fees"
          }
          value={mask(
            hide,
            unitsText(available < 0n ? -available : available) + " ppUSDT",
          )}
        />
        <Field name="Target reserve (ppUSDT)">
          <input
            inputMode="decimal"
            value={reserve}
            onChange={(e) => set(e.target.value)}
          />
        </Field>
        <button
          disabled={loading || reserve === book.reserve}
          onClick={() =>
            run(async () => {
              if (reserve !== "0") checkAmount(reserve);
              await save((b) => ({ ...b, reserve }));
            })
          }
        >
          Save reserve target
        </button>
        {alert}
        <p>
          This is a planning target. It does not lock funds or initiate
          transactions. Check individual note sizes and fees before spending.
        </p>
        <div className="buttons">
          <button onClick={() => go("Earn")}>Deposit USDT</button>
          <button onClick={() => go("Redeem")}>Redeem shares</button>
          <button onClick={() => go("Payroll")}>Payouts</button>
        </div>
      </div>
    </>
  );
}

function Products({
  rows,
  compose,
  repeat,
  busy,
  hide,
  go,
}: Props & { rows: Row[] }) {
  const [text, filter] = useState("");
  const catalog = new Map<string, Row[]>();
  for (const r of rows) {
    const product = r.sale.invoice?.offer;
    if (product?.kind !== "product") continue;
    const list = catalog.get(product.id) || [];
    list.push(r);
    catalog.set(product.id, list);
  }
  return (
    <>
      <div className="buttons">
        <button
          className="primary"
          disabled={busy}
          onClick={() => compose({ kind: "product" })}
        >
          <Plus />
          New private product
        </button>
        <button disabled={busy} onClick={() => go("Copilot")}>
          Store writer
        </button>
      </div>
      <p>
        Your encrypted catalog is built from issued product requests. Create a
        fresh payment link for every sale. The description stays with your
        records unless you share it separately.
      </p>
      {catalog.size === 0 ? (
        <div className="note">
          Set a price and delivery method for your first product. You can reuse
          it after creating its first payment request.
        </div>
      ) : (
        <Field name="Search products">
          <input
            value={text}
            type="search"
            onChange={(e) => filter(e.target.value)}
          />
        </Field>
      )}
      {[...catalog.entries()]
        .filter(([, list]) =>
          list[0].link.title.toLowerCase().includes(text.trim().toLowerCase()),
        )
        .map(([key, items]) => {
          const { link, sale } = items[0];
          const desc = sale.invoice?.offer.desc;
          return (
            <div className="biz-card stack" key={key}>
              <Line
                label={link.title}
                value={mask(hide, link.price + " USDT")}
              />
              <small>
                {link.store} ·{" "}
                {link.file ? "Encrypted file" : "Manual fulfillment"} ·{" "}
                {items.filter((x) => x.verified).length} collected of{" "}
                {items.length} requests
              </small>
              {desc && (
                <details>
                  <summary>Product copy</summary>
                  <p>{desc}</p>
                  <CopyBox label="Copy description" value={desc} />
                </details>
              )}
              <div className="buttons">
                <button disabled={busy} onClick={() => repeat(sale)}>
                  New checkout
                </button>
                <button disabled={busy} onClick={() => go("Orders")}>
                  Review orders
                </button>
              </div>
            </div>
          );
        })}
    </>
  );
}
