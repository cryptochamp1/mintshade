# Mintshade team API

Use this optional API for a support desk or back-office integration. It publishes a merchant-selected status snapshot and accepts proposed invoice drafts for review. It has no custody of wallet keys and cannot sign, create a payment link, send funds, verify a payment or release a file.

## Connect

1. In the hosted app's team settings, the merchant creates a team workspace and backs up the updated encrypted business book. The owner credential controls the workspace. Keep the backup and password separate.
2. Issue a **viewer** key to read status or an **operator** key to read status and propose invoices. Use one key per integration and send it through a secure channel. A newly issued key appears once.
3. For a human teammate, use the **Team console** with the full `ms_team_` credential. No wallet is needed. For an API client, remove the `ms_team_` prefix and send the remaining 64 lowercase hexadecimal characters in an `Authorization: Bearer` header.
4. The owner chooses **Publish snapshot** and confirms it. The first snapshot is empty until this step. Publish again to replace it, or clear it to withdraw access to the current snapshot. No background synchronization occurs.

Use the copied team API URL, including its trailing slash. Connect over HTTPS or use loopback for development. The UI uses the same origin and omits cookies and referrers. The endpoint does not enable cross-origin browser requests. Keep credentials out of URLs, public frontend bundles, shell history, output and logs.

## Example operator client

Provide `TEAM_URL` and `TEAM_KEY` through your deployment's secret manager. Run the example with Node.js 24. Reuse the same `REQUEST_ID` across retries of one logical submission. Generate a fresh value with `randomBytes(16).toString("hex")` for each separate proposal and save it before the first attempt.

```js
const url = new URL(process.env.TEAM_URL);
const token = process.env.TEAM_KEY.replace(/^ms_team_/, "");
if (!/^[a-f0-9]{64}$/.test(token) || !url.pathname.endsWith("/api/business/")) {
  throw new Error("Check team configuration");
}
const options = {
  redirect: "error",
  headers: { Authorization: "Bearer " + token },
};
const snapshot = await fetch(new URL("events", url), options);
if (!snapshot.ok) throw new Error("Snapshot failed " + snapshot.status);
const { role, version, updated, events } = await snapshot.json();
if (role === "operator") {
  const response = await fetch(url, {
    ...options,
    method: "POST",
    headers: {
      ...options.headers,
      "Content-Type": "application/json",
      "Idempotency-Key": process.env.REQUEST_ID,
    },
    body: JSON.stringify({ action: "draft", title: "Design services", cents: 3850 }),
  });
  if (!response.ok) throw new Error("Proposal failed " + response.status);
  const { id, status } = await response.json();
}
```

A successful response indicates that a proposal reached the merchant's queue. The merchant still has to open it, check the terms and create a payment request in the wallet.

## Routes

All requests require a bearer credential. POST accepts a single JSON object with exactly the indicated fields. The request body limit is 96,000 bytes. Times are Unix milliseconds. Responses are JSON with `Cache-Control: no-store`.

| Route | Access | Result |
| --- | --- | --- |
| `GET /api/business/events` | All roles | `{role, version, updated, events}` with the latest manually published snapshot |
| `GET /api/business/` | All roles | Same snapshot. Owners additionally see delegated key IDs and roles, pending drafts and the last 60 recorded changes |
| `POST /api/business/` | By action | See below |

| POST body | Access | Result |
| --- | --- | --- |
| `{"action":"create"}` | New random owner credential or existing owner | Creates an isolated workspace using the supplied bearer as its owner credential. Repeating the call returns `{"ok":true}`. Use 32 cryptographically random bytes encoded as lowercase hex. Never supply a wallet secret. |
| `{"action":"issue","role":"operator"}` | Owner | Returns `{id,token}` once. Allowed roles are `viewer` and `operator`. Up to 50 active member keys. |
| `{"action":"revoke","id":"…"}` | Owner | Disables one member key immediately. Use its full ID from the owner response. |
| `{"action":"publish","version":0,"events":[]}` | Owner | Replaces the snapshot, returning its new version. Match the current version on every write. An empty list clears the snapshot. |
| `{"action":"draft","title":"Design services","cents":3850}` | Owner or operator | Requires a random 32-character lowercase hex `Idempotency-Key` header. Returns `{id,status}`. Repeating the same terms with the same key and credential returns the existing draft's current status. |
| `{"action":"review","id":"…","status":"Opened"}` | Owner | Moves a pending draft out of the queue. Use `Opened` or `Dismissed`. This is only a queue status. |

Each snapshot contains at most 500 records. Each record has exactly three fields.

- `id` is a unique 32-character lowercase hex pseudonym. Never send an order ID, payment ID or wallet address. The UI derives a stable workspace-specific pseudonym locally.
- `time` is a positive timestamp rounded down to a whole UTC hour.
- `status` is one of `Open`, `Reserved`, `Submitted`, `Verified`, `Delivered`, `Expired`, `Refunded`, `Canceled` or `Review`.

Proposals accept integer hundredths of USDT, from 1 to 1,000,000,000 inclusive. A workspace can have at most 100 pending drafts. The title must be one of `Professional services`, `Design services`, `Monthly retainer`, `Digital resources`, `Consultation`, `Software services`, `Editorial services` or `Photography`.

Failures return `{"error":"…"}`. Handle validation errors (400), authentication (401), missing permission (403), unknown record or path (404), unsupported method (405), version, idempotency or queue conflict (409), oversized requests (413) and incorrect media type (415). Refresh before retrying a stale snapshot. Reconcile any uncertain key issuance or review outcome against the owner view before trying again.

## Privacy and deployment

Only the owner can publish. Status, coarse timing, volume and recurring pseudonyms can reveal business patterns. Treat published statuses as manually supplied records. Verify payments in the merchant wallet before fulfillment. Revocation prevents further requests. It cannot erase copies already seen by a delegate.

The service stores credential hashes, access metadata, the latest snapshot, generic draft titles and exact draft amounts, review history and change records in PostgreSQL (offline default `.local/business.db`). The server receives bearer secrets over the connection. Operators, infrastructure and proxies may observe network metadata. The UI excludes order amounts, identities, links, private notes, payment identifiers and attachments from the published snapshot. The service cannot check whether a custom integration misuses an allowed field to encode sensitive information.

For public hosting use TLS, restrict database and backup access, remove authorization headers and request bodies from logs, configure quotas and rate limits including workspace creation, and set a retention policy. The sample service has no automatic key expiry, owner recovery service or audit retention cleanup. Replace and revoke delegated keys as needed. Keep server data outside the public web root.

Run `node --test tests/team.mjs` for service tests and `node tests/copilot-ui.mjs` for a local, wallet-free browser test. Set `CHROMIUM_PATH` if Chromium is installed in a custom location.
