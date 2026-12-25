import { useEffect, useRef, useState } from "react";
import { Users, Copy, RotateCw, ShieldCheck } from "lucide-react";
import type { Draft } from "./copilotEngine";
import "./team.css";
type Event = { id: string; status: string; time: number };
type Role = "viewer" | "operator" | "owner";
type TeamData = {
  role: Role;
  version: number;
  updated: number;
  events: Event[];
  keys?: { id: string; role: Role; created: number; revoked: number | null }[];
  drafts?: { actor: string; id: string; title: string; cents: number }[];
  audit?: { actor: string; stamp: number; event: string; target: string }[];
};
type Props = {
  workspace?: string;
  hide?: boolean;
  save?: (token: string) => Promise<void>;
  events?: Event[];
  onDraft?: (d: Draft) => void;
};
const titles = [
  "Professional services",
  "Design services",
  "Monthly retainer",
  "Digital resources",
  "Consultation",
  "Software services",
  "Editorial services",
  "Photography",
];
const allowed = new Set([
  "Open",
  "Reserved",
  "Submitted",
  "Verified",
  "Delivered",
  "Expired",
  "Refunded",
  "Canceled",
  "Review",
]);
const hex = (array: Uint8Array) =>
  Array.from(array, (v) => v.toString(16).padStart(2, "0")).join("");
const random = (size: number) =>
  hex(crypto.getRandomValues(new Uint8Array(size)));
const hosted = () =>
  window.isSecureContext &&
  ["http:", "https:"].includes(location.protocol) &&
  !["app.mintshade.local", "localhost.invalid"].includes(location.hostname);
const endpoint = () => new URL("/api/business/", location.origin).href;
const stamp = (ms: number) => new Date(ms).toLocaleString();
const short = (id: string) => id.slice(0, 8).toUpperCase();
async function request<T = unknown>(
  key: string,
  body?: object,
  attempt?: string,
): Promise<T> {
  if (!hosted())
    throw Error(
      "Use the secure hosted application to access the team service.",
    );
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error("Invalid access key.");
  const response = await fetch(endpoint(), {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
      ...(attempt ? { "Idempotency-Key": attempt } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw Error("Team service unavailable.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Team service unavailable.");
  return result;
}
async function snapshot(events: Event[], key: string) {
  if (events.length > 500) throw Error("Publish up to 500 records at once.");
  return Promise.all(
    events.map(async (e) => {
      const bytes = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode("mintshade-team-event:" + key + ":" + e.id),
      );
      return {
        id: hex(new Uint8Array(bytes)).slice(0, 32),
        time: Math.floor(e.time / 3600000) * 3600000,
        status: allowed.has(e.status) ? e.status : "Review",
      };
    }),
  );
}
function Clip({ value, caption }: { value: string; caption: string }) {
  const [copied, ok] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <div className="team-clip">
      <input
        ref={field}
        type="text"
        readOnly
        aria-label={caption}
        value={value}
        autoComplete="off"
        onFocus={(e) => e.target.select()}
      />
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            ok(true);
            setTimeout(() => ok(false), 2800);
          } catch {
            field.current?.select();
          }
        }}
      >
        <Copy />
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
export function Team(props: Props) {
  if (!hosted())
    return (
      <div className="ms-team">
        <h2>
          <Users /> Team &amp; API
        </h2>
        <p>
          Team access requires a secure web connection to the merchant service.
          Open Mintshade in the hosted browser app to use a team key or manage
          your workspace.
        </p>
      </div>
    );
  return <Console {...props} />;
}
function Console({ save, workspace, events = [], onDraft, hide }: Props) {
  const [token, setToken] = useState(""),
    [manual, enter] = useState(""),
    [issued, show] = useState(""),
    [data, load] = useState<TeamData>();
  const [busy, start] = useState(false),
    [error, fail] = useState(""),
    [feedback, report] = useState("");
  const [role, select] = useState("viewer"),
    [amount, setAmount] = useState(""),
    [title, choose] = useState(titles[0]);
  const [confirm, ask] = useState("");
  const draftId = useRef("");
  const key = save ? workspace || token : token;
  const owner = !!save && data?.role === "owner";
  async function refresh(k = key) {
    const next = await request<TeamData>(k);
    if (!save && next.role === "owner")
      throw Error("Use the owner wallet for administration.");
    load(next);
  }
  async function run(job: () => Promise<void>) {
    if (busy) return;
    start(true);
    fail("");
    report("");
    try {
      await job();
    } catch (e) {
      const message = (e as Error).message;
      if (message === "Access key was rejected.") {
        load(undefined);
        show("");
        setToken("");
      }
      fail(message.slice(0, 190));
    } finally {
      start(false);
      ask("");
    }
  }
  useEffect(() => {
    if (!save || !workspace) return;
    // Clear data from the previous wallet before loading any replacement.
    load(undefined);
    show("");
    ask("");
    let gone = false;
    request<TeamData>(workspace)
      .then((next) => {
        if (!gone) load(next);
      })
      .catch(() => {
        if (!gone)
          fail(
            "Could not load the team workspace. Check the service and refresh.",
          );
      });
    return () => {
      gone = true;
    };
  }, [workspace, !!save]);
  function submit() {
    return run(async () => {
      if (
        !/^\d{1,8}(?:\.\d{1,2})?$/.test(amount) ||
        Number(amount) <= 0 ||
        Number(amount) > 1e7
      )
        throw Error(
          "Enter a positive USDT amount with up to two decimal places.",
        );
      draftId.current ||= random(16);
      const item = await request<{ id: string }>(
        key,
        { action: "draft", title, cents: Math.round(Number(amount) * 100) },
        draftId.current,
      );
      draftId.current = "";
      setAmount("");
      report(
        "Sent draft " +
          short(item.id) +
          " for review. No payment request was issued.",
      );
      if (owner) await refresh();
    });
  }
  return (
    <div className="ms-team">
      <div className="team-bar">
        <h2>
          <Users />
          {save ? "Team & API" : "Team console"}
        </h2>
        {key && (
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => refresh())}
          >
            <RotateCw />
            Refresh
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {feedback && (
        <p role="status" className="team-success">
          {feedback}
        </p>
      )}
      {!key && save && (
        <>
          <p>
            Create a separate team workspace. Your encrypted business book keeps
            its owner key. No orders are shared automatically.
          </p>
          <button
            className="primary"
            type="button"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const k = random(32);
                await request(k, { action: "create" });
                await save(k);
                setToken(k);
                await refresh(k);
                report(
                  "Workspace created. Back up the updated business book before inviting others.",
                );
              })
            }
          >
            Create team workspace
          </button>
        </>
      )}
      {!save && !key && (
        <>
          <p>
            Use a viewer or operator key from your merchant. No wallet is
            needed. The key is held in memory until you leave this screen.
          </p>
          <label className="field">
            <span>Team access key</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={80}
              placeholder="ms_team_…"
              value={manual}
              onChange={(e) => enter(e.target.value.trim())}
            />
          </label>
          <button
            type="button"
            className="primary"
            disabled={busy || !manual}
            onClick={() =>
              run(async () => {
                if (!/^ms_team_[0-9a-f]{64}$/.test(manual))
                  throw Error(
                    "Enter the full ms_team_ key. Never paste a wallet secret.",
                  );
                const k = manual.slice(8);
                await refresh(k);
                setToken(k);
                enter("");
              })
            }
          >
            Open team console
          </button>
        </>
      )}
      {!!key && data && (
        <>
          <div className="team-bar">
            <b>
              <ShieldCheck />{" "}
              {data.role === "operator"
                ? "Operator · Status and drafts"
                : data.role === "viewer"
                  ? "Viewer · Status only"
                  : "Workspace owner"}
            </b>
            {!save && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setToken("");
                  enter("");
                  load(undefined);
                  report("");
                  fail("");
                  setAmount("");
                  draftId.current = "";
                }}
              >
                Disconnect
              </button>
            )}
          </div>
          <small>
            The service sees status snapshots, generic draft titles and prices,
            and access metadata. Only the owner reviews drafts. A team key
            cannot sign, pay or release an order. Use trusted channels for keys.
          </small>
          <div>
            <small>Team API URL · use only with a trusted integration</small>
            <Clip value={endpoint()} caption="Team API URL" />
          </div>
          {owner && (
            <>
              <section>
                <h3>Access keys</h3>
                <div className="team-bar">
                  <select
                    aria-label="New key role"
                    value={role}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="viewer">Viewer · read status</option>
                    <option value="operator">Operator · submit drafts</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy || !!issued}
                    onClick={() =>
                      run(async () => {
                        const result = await request<{ token: string }>(key, {
                          action: "issue",
                          role,
                        });
                        show("ms_team_" + result.token);
                        await refresh();
                      })
                    }
                  >
                    Issue key
                  </button>
                </div>
                {issued && (
                  <div className="team-issued">
                    <b>Copy this secret once</b>
                    <small>
                      Anyone with it has the selected permissions until you
                      revoke it.
                    </small>
                    <Clip value={issued} caption="New team key" />
                    <button type="button" onClick={() => show("")}>
                      Hide key
                    </button>
                  </div>
                )}
                {data.keys?.map((k) => (
                  <div key={k.id} className="team-bar">
                    <small>
                      {short(k.id)} · {k.role} · {stamp(k.created)}
                    </small>
                    {k.revoked ? (
                      <small>Revoked</small>
                    ) : (
                      <button
                        disabled={busy}
                        type="button"
                        onClick={() =>
                          confirm !== k.id
                            ? ask(k.id)
                            : run(async () => {
                                await request(key, {
                                  action: "revoke",
                                  id: k.id,
                                });
                                show("");
                                await refresh();
                              })
                        }
                      >
                        {confirm === k.id ? "Confirm revoke" : "Revoke"}
                      </button>
                    )}
                  </div>
                ))}
              </section>
              <section>
                <h3>Publish status only</h3>
                <p>
                  Replace the current snapshot with {events.length} local
                  records. Members see a pseudonymous ID, status and hour.
                  Customer names, order prices, order codes, links and files
                  stay out of this snapshot.
                </p>
                <div className="team-bar">
                  {["Publish", "Clear"].map((action) => (
                    <button
                      key={action}
                      disabled={
                        busy ||
                        (action === "Publish"
                          ? !events.length
                          : !data.events.length)
                      }
                      type="button"
                      onClick={() =>
                        confirm !== action
                          ? ask(action)
                          : run(async () => {
                              await request(key, {
                                action: "publish",
                                version: data.version,
                                events:
                                  action === "Publish"
                                    ? await snapshot(events, key)
                                    : [],
                              });
                              await refresh();
                              report("Team snapshot updated.");
                            })
                      }
                    >
                      {confirm === action ? "Confirm " : ""}
                      {action} snapshot
                    </button>
                  ))}
                </div>
              </section>
            </>
          )}
          <section>
            <h3>Shared status · {data.events.length}</h3>
            <small>
              {data.version
                ? "Last published " + stamp(data.updated)
                : "The owner has not published a snapshot yet."}{" "}
              Refresh for updates. Confirm live payments in the merchant wallet.
            </small>
            <div className="team-scroll">
              {data.events.map((e) => (
                <div className="team-bar" key={e.id}>
                  <small>
                    {short(e.id)} · {stamp(e.time)}
                  </small>
                  <b>{e.status}</b>
                </div>
              ))}
            </div>
          </section>
          {data.role !== "viewer" && (
            <section>
              <h3>Propose an invoice</h3>
              <small>
                One generic title and amount only. The server records drafts for
                owner review.
              </small>
              <label className="field">
                <span>Draft category</span>
                <select
                  value={title}
                  onChange={(e) => {
                    choose(e.target.value);
                    draftId.current = "";
                  }}
                >
                  {titles.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Proposed USDT amount</span>
                <input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    draftId.current = "";
                  }}
                />
              </label>
              <button type="button" disabled={busy || !amount} onClick={submit}>
                Submit draft for review
              </button>
            </section>
          )}
          {owner && (
            <>
              <section>
                <h3>Pending drafts · {data.drafts?.length}</h3>
                {data.drafts?.map((d) => (
                  <div key={d.id} className="team-review">
                    <b>
                      {d.title} ·{" "}
                      {hide ? "••••" : (d.cents / 100).toFixed(2) + " USDT"}
                    </b>
                    <small>
                      Draft {short(d.id)} from key {short(d.actor)}
                    </small>
                    <div className="team-bar">
                      {["Opened", "Dismissed"].map((status) => (
                        <button
                          key={status}
                          disabled={busy || (status === "Opened" && !onDraft)}
                          type="button"
                          onClick={() =>
                            run(async () => {
                              await request(key, {
                                action: "review",
                                id: d.id,
                                status,
                              });
                              if (status === "Opened")
                                onDraft?.({
                                  title: d.title,
                                  price: d.cents / 100,
                                  delivery: "Manual",
                                });
                              await refresh();
                            })
                          }
                        >
                          {status === "Opened" ? "Review in editor" : "Dismiss"}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
              <section>
                <h3>Recent activity</h3>
                <small>Last 60 changes · actor key and affected record</small>
                <div className="team-scroll">
                  {data.audit?.map((a, i) => (
                    <div key={i} className="team-bar">
                      <b>{a.event}</b>
                      <small>
                        {short(a.actor)} → {short(a.target)} · {stamp(a.stamp)}
                      </small>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
