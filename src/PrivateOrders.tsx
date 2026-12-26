import { automatic, labels } from "./products";
import { CustomTip, Delivered } from "./Delivery";
import { verifyPublic } from "./publicPayment";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  FileDown,
  CheckCircle2,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Fingerprint,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { CopyBox, Field, Line } from "./ui";
import type { Account } from "./pool";
import {
  type Checkout,
  type Status,
  type Sale,
  type Snapshot,
  type FileItem,
  type Invoice,
  parseLink,
  service,
  getFile,
  shareURL,
  reconcileOrder,
  matchNote,
  readAttempt,
  rememberSubmission,
  pinSeller,
  redactedReceipt,
} from "./settlement";

const date = (ms: number) => new Date(ms).toLocaleString();
function codeOf(link: Checkout) {
  return link.code.slice(0, 8).toUpperCase();
}

export function Terms({
  link,
  status,
  buyer,
  masked = false,
}: {
  link: Checkout;
  status?: Status;
  buyer?: boolean;
  masked?: boolean;
}) {
  const [whole, decimals = ""] = link.amount.split(".");
  const rounded =
    decimals.length > 6 && !(whole === "0" && decimals.startsWith("000000"));
  const price = masked ? "••••" : link.price + " USDT";
  const value = masked
    ? "••••"
    : (rounded ? "≈ " + whole + "." + decimals.slice(0, 6) : link.amount) +
      " " +
      link.token;
  return (
    <>
      <div className="between wrap">
        <span className="chip">Order {codeOf(link)}</span>
        {link.store && <strong>{link.store}</strong>}
      </div>
      <h2>{link.title}</h2>
      <div className="invoice-amounts">
        {link.price && <Line label="Invoice total" value={price} />}
        {buyer &&
        link.payTo &&
        status?.status === "Open" ? null : link.payTo ? (
          <Line
            label={
              status?.publicHash ||
              status?.status === "Verified" ||
              status?.status === "Delivered"
                ? "Payment"
                : "Accepted"
            }
            value={
              status?.publicHash
                ? price
                : status?.status === "Verified" ||
                    status?.status === "Delivered"
                  ? value
                  : "USDT or private USDT"
            }
          />
        ) : (
          <Line label="Merchant receives" value={value} />
        )}
        {link.due && (
          <Line
            label="Invoice due"
            value={new Date(link.due + "T12:00").toLocaleDateString()}
          />
        )}
        <Line
          label={link.block ? "Quote expires" : "Request expires"}
          value={date(link.deadline)}
        />
        <Line
          label={link.product ? "Product" : "Delivery"}
          value={
            link.product
              ? labels[link.product]
              : link.file
                ? "Encrypted file"
                : "Merchant confirmation"
          }
        />
      </div>
      {!masked && (link.block || rounded) && (
        <details>
          <summary>{rounded ? "Exact amount & fees" : "Quote details"}</summary>
          <p>
            {link.payTo ? "Private option · " : ""}
            {link.amount} {link.token} before relay fees.{" "}
            {link.block && (
              <>
                Quoted at BNB block {link.block}. A new quote may change the
                share amount while keeping the invoice total fixed.
              </>
            )}
          </p>
        </details>
      )}
    </>
  );
}

function Identity({ link, state }: { link: Checkout; state: Status }) {
  const [feedback, report] = useState("");
  const fp = state.fingerprint;
  if (!fp && !state.identityChanged)
    return (
      <small>
        Unsigned request. Confirm the merchant and order code independently
        before paying.
      </small>
    );
  return (
    <div className={state.identityChanged ? "error" : "order-identity"}>
      {state.identityChanged && (
        <strong role="alert">
          Seller identity changed. Checkout is paused. Contact the seller
          through a trusted channel.
        </strong>
      )}
      <details>
        <summary>
          <Fingerprint aria-hidden />{" "}
          {state.identityChanged
            ? "Review seller change"
            : state.knownSeller
              ? "Known seller on this device"
              : "Signed invoice · New seller"}
        </summary>
        <p>
          {state.knownSeller
            ? "This signature matches your saved key."
            : "Compare this code directly with the seller before trusting it. A signature alone cannot confirm a business identity."}
        </p>
        <code>{fp?.match(/.{4}/g)?.join(" ") || "Missing signature"}</code>
        <button
          onClick={async () => {
            try {
              const remove = state.identityChanged || state.knownSeller;
              await pinSeller(link, remove ? undefined : fp);
              report(
                remove
                  ? "Saved seller forgotten."
                  : "Seller remembered on this browser.",
              );
            } catch {
              report("Could not update this device. Check browser storage.");
            }
          }}
        >
          {state.identityChanged || state.knownSeller
            ? "Forget saved seller"
            : "Remember seller"}
        </button>
        {feedback && <small role="status">{feedback}</small>}
      </details>
    </div>
  );
}

function Receipt({ link, state }: { link: Checkout; state: Status }) {
  const [issue, report] = useState("");
  const text = redactedReceipt(link, state);
  return (
    <details className="order-receipt">
      <summary>Redacted receipt</summary>
      <p>
        Only the short reference, status, date and network are included. This is
        a summary for your records, not independent proof of payment.
      </p>
      <pre>{text}</pre>
      <div className="buttons">
        <a
          className="button"
          download={"mintshade-" + codeOf(link) + ".txt"}
          href={"data:text/plain;charset=utf-8," + encodeURIComponent(text)}
        >
          <FileDown />
          Download receipt
        </a>
        {typeof navigator.share === "function" && (
          <button
            onClick={async () => {
              try {
                await navigator.share({ title: "Mintshade receipt", text });
              } catch (e) {
                if ((e as Error).name !== "AbortError")
                  report("Download the receipt to share it.");
              }
            }}
          >
            <Share2 />
            Share receipt
          </button>
        )}
      </div>
      {issue && <small>{issue}</small>}
    </details>
  );
}

function Recovery({ link }: { link: Checkout }) {
  const [reference, input] = useState("");
  const [record, load] = useState<Awaited<ReturnType<typeof readAttempt>>>();
  const [message, report] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    let active = true;
    readAttempt(link)
      .then((value) => {
        if (active) load(value);
      })
      .catch(() =>
        report("Local attempt unavailable. Check your wallet history."),
      );
    return () => {
      active = false;
    };
  }, [link.currentFragment]);
  return (
    <div className="note stack">
      <strong>Payment attempt in progress. Do not pay again.</strong>
      {record && (
        <small>This device reserved payment on {date(record.at)}.</small>
      )}
      {record?.hash ? (
        <>
          <p>
            A transaction reference was saved. Retry the notification without
            sending funds.
          </p>
          {/^0x[a-f0-9]{64}$/i.test(record.hash) && (
            <a
              href={"https://bscscan.com/tx/" + record.hash}
              target="_blank"
              rel="noreferrer"
            >
              Review transaction on BscScan
            </a>
          )}
          <button
            disabled={busy}
            onClick={async () => {
              wait(true);
              try {
                await service(link, "submit", {
                  attempt: record.attempt,
                  publicHash: record.publicPayment ? record.hash : undefined,
                });
                report("Merchant notified. Checking status…");
              } catch {
                report(
                  "Notification failed. Ask the merchant to sync before taking any action.",
                );
              } finally {
                wait(false);
              }
            }}
          >
            Retry status update
          </button>
        </>
      ) : (
        <p>
          If interrupted, check wallet history and ask the merchant to sync
          using order {codeOf(link)}. Never send your access link.
        </p>
      )}
      {record?.publicPayment && !record.hash && link.payTo && (
        <>
          <Field name="Already sent? USDT transaction hash">
            <input
              placeholder="0x…"
              value={reference}
              onChange={(e) => input(e.target.value.trim())}
            />
          </Field>
          <button
            disabled={busy || !reference}
            onClick={async () => {
              wait(true);
              try {
                await verifyPublic(link, reference, link.payTo!);
                await rememberSubmission(link, reference);
                load(await readAttempt(link));
                report("Transfer checked. Retry the notification below.");
              } catch {
                report(
                  "No matching confirmed transfer yet. Wait for three confirmations and check the hash.",
                );
              } finally {
                wait(false);
              }
            }}
          >
            Check transfer
          </button>
        </>
      )}
      {message && <small role="status">{message}</small>}
    </div>
  );
}

export function BuyerOrder({
  link,
  state,
  error,
}: {
  link: Checkout;
  state?: Status;
  error: string;
}) {
  const [file, setFile] = useState<FileItem>();
  const [problem, failed] = useState("");
  const [requested, request] = useState(false);
  const status = state?.status;
  useEffect(() => {
    request(false);
    failed("");
    setFile(undefined);
  }, [link.currentFragment]);
  useEffect(() => {
    let active = true;
    if (state?.payload && status === "Delivered")
      getFile(link, state)
        .then((item) => {
          if (active) setFile(item);
        })
        .catch(() => {
          if (active)
            failed("File could not be decrypted. Ask the seller for help.");
        });
    return () => {
      active = false;
    };
  }, [state?.payload, status, link.currentFragment]);
  return (
    <section className="panel stack order-card buyer-invoice">
      {state && <Terms link={link} status={state} buyer />}
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {!state && !error && <p>Checking invoice…</p>}
      {status === "Open" && (
        <>
          <Identity link={link} state={state!} />
          {state?.pending && (
            <div className="note">
              Waiting for the encrypted upload to finish.
            </div>
          )}
          {link.product === "donation" && !state?.identityChanged && !error && (
            <CustomTip link={link} />
          )}
          <details>
            <summary>What stays private?</summary>
            <p>
              {link.payTo &&
                "Standard USDT payments expose the sender, recipient and amount. This link includes the seller’s wallet. "}
              A relayed in-pool transfer shields both addresses and the payment
              amount from public chain observers. Timing, public tags, relay
              fees, funding deposits and exits can still be visible. The order
              service sees order status and connection metadata. Anyone with
              this link can see the invoice and collect the delivery. Keep it
              private.
            </p>
          </details>
        </>
      )}
      {status === "Expired" &&
        (link.price && !state?.canceled ? (
          <div className="note stack">
            <strong>
              {link.product === "donation"
                ? "Waiting for a fresh donation quote."
                : "The quote expired. Your invoice total is unchanged."}
            </strong>
            {requested || state?.requested ? (
              <p>
                Fresh quote requested. This page updates when the merchant
                approves.
              </p>
            ) : (
              <button
                disabled={!!error}
                onClick={async () => {
                  request(true);
                  failed("");
                  try {
                    await service(link, "refresh");
                  } catch (e) {
                    request(false);
                    failed((e as Error).message);
                  }
                }}
              >
                <RefreshCw />
                Request fresh quote
              </button>
            )}
          </div>
        ) : (
          <div className="error">
            This quote expired or was canceled. Ask the seller for a new link.
          </div>
        ))}
      {status === "Reserved" && <Recovery link={link} />}
      {status === "Submitted" && (
        <div className="note">
          Payment submitted · Awaiting merchant verification. Keep this access
          link private.
        </div>
      )}
      {(status === "Verified" || status === "Delivered") && (
        <>
          <h2 className="green">
            <CheckCircle2 />
            {status === "Delivered"
              ? link.product === "physical"
                ? "Shipped"
                : "Delivered"
              : "Verified by merchant"}
          </h2>
          <small>
            Merchant confirmation · {date(state!.updatedAt)} · Keep this access
            link private.
          </small>
          {status === "Verified" && (
            <p>Awaiting delivery. This page checks automatically.</p>
          )}
          {link.product === "donation" && <p>Thank you for your support.</p>}
          {file && <Delivered key={link.code} link={link} item={file} />}
          <Receipt link={link} state={state!} />
        </>
      )}
      {problem && <p className="error">{problem}</p>}
    </section>
  );
}

type Props = {
  masked: boolean;
  account: Account;
  sale: Sale;
  snapshot: Snapshot;
  busy: boolean;
  backup: (s: Sale, pass: string) => Promise<void>;
  reissue: (invoice: Invoice) => void;
  onStatus?: (code: string, s: Status) => void;
  onHealth?: (code: string, needsReview: boolean) => void;
  refund?: (sale: Sale) => void;
};
// Browser permission alone never enables alerts. These references live only
// for this Orders view. No subscription, metadata or identifier leaves the tab.
function OrderAlerts({ statuses }: { statuses: Record<string, Status> }) {
  const [enabled, setEnabled] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");
  const seen = useRef(new Set<string>());
  const current = useRef<Notification | undefined>(undefined);
  const supported =
    typeof Notification !== "undefined" &&
    typeof Notification.requestPermission === "function";

  useEffect(() => () => current.current?.close(), []);
  useEffect(() => {
    let changed = false;
    for (const [code, state] of Object.entries(statuses)) {
      if (
        !state.requested &&
        state.status !== "Submitted" &&
        state.status !== "Verified"
      )
        continue;
      const event = code + ":" + state.status + ":" + state.updatedAt;
      if (seen.current.has(event)) continue;
      seen.current.add(event);
      changed = true;
    }
    if (!changed || !enabled) return;
    try {
      if (Notification.permission !== "granted") throw Error();
      current.current?.close();
      current.current = new Notification("Mintshade", {
        body: "An order needs your attention. Open Mintshade to review.",
        tag: "mintshade.orders",
      });
    } catch {
      setEnabled(false);
      setMessage(
        "Alerts unavailable here. Review the Needs attention filter for updates.",
      );
    }
  }, [enabled, statuses]);

  async function toggle() {
    if (enabled) {
      current.current?.close();
      setEnabled(false);
      return;
    }
    setWaiting(true);
    setMessage("");
    try {
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission;
      if (permission !== "granted") throw Error();
      setEnabled(true);
    } catch {
      setMessage(
        "Browser alerts are blocked. Use the Needs attention filter or allow alerts in browser settings.",
      );
    } finally {
      setWaiting(false);
    }
  }

  return (
    <div className="between wrap">
      {supported && (
        <button aria-pressed={enabled} disabled={waiting} onClick={toggle}>
          <Bell aria-hidden />
          {enabled ? "Disable order alerts" : "Enable order alerts"}
        </button>
      )}
      <small role="status">
        {!supported
          ? "Browser alerts unavailable. Review the Needs attention filter here."
          : message ||
            (enabled
              ? "Alerts on while Orders is open. Locking or leaving this screen stops them."
              : "Get a generic browser alert for new payments to review or fresh quote requests while Orders is open.")}
      </small>
    </div>
  );
}
const queueFilters = [
  "All",
  "Needs attention",
  "Awaiting buyer",
  "Complete",
  "Closed",
] as const;
type QueueFilter = (typeof queueFilters)[number];
export function OrderQueue({
  initialCode,
  sales,
  onStatus,
  ...props
}: Omit<Props, "sale" | "onHealth"> & { sales: Sale[]; initialCode?: string }) {
  const [filter, select] = useState<QueueFilter>("All");
  const [query, search] = useState(
    initialCode?.slice(0, 8).toUpperCase() || "",
  );
  const [selected, focus] = useState(initialCode);
  const [pending, health] = useState<Record<string, boolean>>({});
  const [statuses, record] = useState<Record<string, Status>>({});
  const rows = [...sales]
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((sale) => {
      const state = statuses[sale.code];
      const link = parseLink(sale.fragment);
      const text = [
        link.code,
        link.title,
        link.store,
        sale.invoice?.offer.internalNote,
      ]
        .join(" ")
        .toLowerCase();
      const group: QueueFilter = pending[sale.code]
        ? "Needs attention"
        : state?.status === "Delivered"
          ? "Complete"
          : state?.canceled
            ? "Closed"
            : state?.status === "Open"
              ? "Awaiting buyer"
              : "Needs attention";
      return {
        sale,
        group,
        show:
          (filter === "All" || filter === group) &&
          (selected
            ? sale.code === selected
            : text.includes(query.toLowerCase().trim())),
      };
    });
  if (!sales.length) return null;
  return (
    <div className="order-queue stack">
      <OrderAlerts statuses={statuses} />
      <label className="order-search">
        <Search aria-hidden />
        <input
          type="search"
          aria-label="Search private orders"
          placeholder="Search orders"
          title="Search by item, code or private note"
          value={query}
          onChange={(e) => {
            focus(undefined);
            search(e.target.value);
          }}
        />
      </label>
      <div className="queue-tabs" role="group" aria-label="Order status">
        {queueFilters.map((name) => (
          <button
            key={name}
            aria-pressed={name === filter}
            onClick={() => select(name)}
          >
            {name}{" "}
            <span>
              {name === "All"
                ? sales.length
                : rows.filter((r) => r.group === name).length}
            </span>
          </button>
        ))}
      </div>
      {!rows.some((r) => r.show) && <p role="status">No matching orders.</p>}
      {rows.map(({ sale, show }) => (
        <div
          key={sale.code + sale.paymentId}
          className="queue-row"
          hidden={!show}
        >
          <PrivateOrder
            {...props}
            sale={sale}
            onHealth={(code, needs) =>
              health((prev) =>
                prev[code] === needs ? prev : { ...prev, [code]: needs },
              )
            }
            onStatus={(code, s) => {
              record((prev) => ({ ...prev, [code]: s }));
              onStatus?.(code, s);
            }}
          />
        </div>
      ))}
    </div>
  );
}
export function PrivateOrder({
  masked,
  account,
  sale,
  snapshot,
  busy,
  backup,
  reissue,
  onStatus,
  onHealth,
  refund,
}: Props) {
  const link = parseLink(sale.fragment);
  const [status, set] = useState<Status>(),
    [error, fail] = useState(""),
    [working, wait] = useState(false),
    [password, pass] = useState("");
  const [tracking, track] = useState("");
  const [showQR, toggle] = useState(false);
  useEffect(() => {
    if (masked) toggle(false);
  }, [masked]);
  const [now, tick] = useState(Date.now);
  const expired = link.deadline <= now || status?.status === "Expired";
  const published = sale.backedUp;
  const state = status?.status;
  const url = shareURL(sale);
  let note;
  try {
    note = matchNote(snapshot, link.request, account.ownerAddress);
  } catch {}
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 2500);
    return () => clearInterval(timer);
  }, []);
  async function run(job: () => Promise<void>) {
    if (working) return;
    wait(true);
    fail("");
    try {
      await job();
    } catch (e) {
      fail((e as Error).message.slice(0, 190));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (!published) return;
    let current = true;
    reconcileOrder(account, sale, snapshot, false, (initial) => {
      if (current && initial.publicHash && initial.status === "Submitted")
        set(initial);
    })
      .then((result) => {
        if (current) {
          set(result);
          fail("");
        }
      })
      .catch((e) => {
        if (current) fail((e as Error).message.slice(0, 180));
      });
    return () => {
      current = false;
    };
  }, [published, snapshot]);
  useEffect(() => {
    if (!published || !status?.publicHash || status.status !== "Submitted")
      return;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const next = await reconcileOrder(account, sale, snapshot);
        if (active) {
          set(next);
          fail("");
        }
      } catch {
        /* the first error remains visible alongside manual retry */
      }
    }, 12000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [published, status?.publicHash, state, snapshot]);
  useEffect(() => {
    if (!status) return;
    const {
      latest: _checkout,
      payload: _file,
      details: _details,
      ...safe
    } = status;
    onStatus?.(sale.code, safe);
  }, [status]);
  useEffect(() => {
    onHealth?.(
      sale.code,
      !!error ||
        !published ||
        (!status?.canceled && expired && state === "Open"),
    );
  }, [error, published, expired, state]);
  useEffect(() => {
    if (
      !published ||
      !status ||
      status.canceled ||
      status.requested ||
      !["Open", "Expired", "Reserved"].includes(status.status)
    )
      return;
    let active = true;
    const timer = setTimeout(async () => {
      if (!active) return;
      try {
        const next = await service(link, "read", { sale });
        if (active)
          set((current) =>
            current && current.updatedAt > next.updatedAt ? current : next,
          );
      } catch (e) {
        if (active) fail((e as Error).message.slice(0, 180));
      }
    }, 15000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [status, published]);
  const disabled = busy || working;
  return (
    <article className="stack sale order-card">
      <Terms link={link} status={status} masked={masked} />
      {link.price && <small>Preferred balance · {link.settle}</small>}
      {(state === "Verified" || state === "Delivered") &&
        link.price &&
        (status?.publicHash ? "USDT" : "ppUSDT") !== link.settle && (
          <small>
            Paid in {status?.publicHash ? "USDT" : "private USDT"}. Review
            conversion in Treasury.
          </small>
        )}
      <strong className="green">
        {status?.canceled
          ? "Canceled"
          : (state === "Open" || !state) && expired
            ? "Expired"
            : state === "Submitted"
              ? status?.publicHash
                ? "Submitted · Checking BNB Chain"
                : "Submitted · Sync to verify"
              : state === "Reserved"
                ? "Payment attempt reserved"
                : state || (published ? "Checking order…" : "Backup required")}
      </strong>
      {!masked && sale.invoice?.offer.internalNote && (
        <details>
          <summary>Private merchant note</summary>
          <p>{sale.invoice.offer.internalNote}</p>
        </details>
      )}
      {!masked && status?.details && (
        <details className="private-delivery">
          <summary>
            {link.product === "physical"
              ? "Encrypted shipping details"
              : "Encrypted project brief"}
          </summary>
          <p>{status.details}</p>
        </details>
      )}
      {status?.suggested && !masked && (
        <div className="note">
          Requested donation · {status.suggested.toFixed(2)} USDT. Review the
          new amount before issuing a quote.
        </div>
      )}
      {status?.requested && !status.suggested && (
        <div className="note">
          Your buyer requested a fresh quote. Renew this order to keep the same
          link.
        </div>
      )}
      {status?.fingerprint && (
        <details>
          <summary>Seller signature</summary>
          <p>Compare this code with your buyer through a trusted channel.</p>
          <code>{status.fingerprint.match(/.{4}/g)?.join(" ")}</code>
        </details>
      )}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {!published && !expired && (
        <>
          <p>
            {sale.invoice?.offer.asset &&
              "Keep your original file. Backups store its key and reference. Finish the upload on this device. "}
            Save an encrypted backup before sharing. It contains your notes,
            this invoice and the information needed to collect payments and
            deliver files. Keep the password separately.
          </p>
          <Field name="Order backup password">
            <input
              autoComplete="new-password"
              type="password"
              value={password}
              onChange={(e) => pass(e.target.value)}
              placeholder="At least 14 characters"
            />
          </Field>
          <button
            className="primary"
            disabled={disabled || password.length < 14}
            onClick={() =>
              run(async () => {
                await backup(sale, password);
                pass("");
              })
            }
          >
            <ShieldCheck />
            Back up & share
          </button>
        </>
      )}
      {published &&
        state === "Open" &&
        !status?.pending &&
        !expired &&
        !error && (
          <>
            <small>
              Keep the encrypted download safe. Share only with your buyer.
              Anyone with this link can collect the delivery.
            </small>
            {["localhost", "127.0.0.1", "[::1]"].includes(
              location.hostname,
            ) && (
              <small>
                Local preview · This link only works in another browser on this
                computer. Other devices need the same service on a trusted HTTPS
                origin.
              </small>
            )}
            {masked ? (
              <small>Show amounts to view or share this payment link.</small>
            ) : (
              <CopyBox value={url} label="Copy payment link" />
            )}
            <div className="buttons">
              {!masked && new TextEncoder().encode(url).length <= 2100 && (
                <button onClick={() => toggle(!showQR)}>
                  {showQR ? "Hide QR" : "Show QR code"}
                </button>
              )}
              <button
                disabled={disabled}
                onClick={() =>
                  run(async () => set(await service(link, "cancel", { sale })))
                }
              >
                Cancel request
              </button>
            </div>
            {!masked && showQR && (
              <div className="qr">
                <QRCodeSVG size={340} value={url} level="M" />
              </div>
            )}
          </>
        )}
      {published &&
        state === "Expired" &&
        !status?.canceled &&
        sale.terms?.slot &&
        !note && (
          <button
            disabled={disabled}
            onClick={() =>
              run(async () => set(await service(link, "cancel", { sale })))
            }
          >
            Cancel and release reservation
          </button>
        )}
      {sale.invoice &&
        expired &&
        !error &&
        !status?.canceled &&
        !note &&
        (!published || state === "Expired" || state === "Open") && (
          <button
            disabled={disabled}
            onClick={() =>
              run(async () => {
                if (
                  published &&
                  (await service(link, "read", { sale })).status !== "Expired"
                )
                  throw Error("Check the previous request before reissuing.");
                reissue({
                  ...sale.invoice!,
                  offer: {
                    ...sale.invoice!.offer,
                    price: status?.suggested ?? sale.invoice!.offer.price,
                  },
                  renewCode: sale.code,
                });
              })
            }
          >
            {status?.suggested
              ? "Review donation amount"
              : "Refresh expired invoice"}
          </button>
        )}
      {note && (
        <a
          href={"https://bscscan.com/tx/" + note.txHash}
          rel="noreferrer"
          target="_blank"
        >
          View payment on BscScan
        </a>
      )}
      {state === "Verified" && !masked && link.product === "physical" && (
        <Field name="Carrier and tracking reference (optional)">
          <input
            maxLength={160}
            value={tracking}
            onChange={(e) => track(e.target.value)}
          />
        </Field>
      )}
      {state === "Verified" &&
        (!masked || !link.inbox) &&
        !link.file &&
        !automatic(link.product) && (
          <button
            className="primary"
            disabled={disabled}
            onClick={() =>
              run(async () => {
                await account.check();
                set(
                  await reconcileOrder(
                    account,
                    sale,
                    snapshot,
                    true,
                    undefined,
                    tracking,
                  ),
                );
              })
            }
          >
            {link.product === "physical"
              ? "Confirm shipment"
              : link.product === "service"
                ? "Mark service complete"
                : "Confirm manual delivery"}
          </button>
        )}
      {state === "Delivered" && (
        <small>
          Delivered {date(status!.updatedAt)} ·{" "}
          {link.product
            ? labels[link.product]
            : link.file
              ? "Encrypted file released"
              : "Manually confirmed"}
        </small>
      )}
      {(state === "Verified" || state === "Delivered") && (
        <>
          <Receipt link={link} state={status!} />
          {refund && !status?.publicHash && (
            <button disabled={disabled} onClick={() => refund(sale)}>
              Manage refund
            </button>
          )}
        </>
      )}
      {published && ((!state && error) || status?.pending) && !expired && (
        <button
          disabled={disabled}
          onClick={() =>
            run(async () => {
              await account.check();
              set(await service(link, "create", { sale }));
            })
          }
        >
          Retry saved publication
        </button>
      )}
      {published && state !== "Delivered" && error && (
        <button
          disabled={disabled}
          onClick={() =>
            run(async () => set(await reconcileOrder(account, sale, snapshot)))
          }
        >
          <RefreshCw />
          Retry verification
        </button>
      )}
    </article>
  );
}
