# Mintshade on Vercel and Neon

The web application uses a Vite build and a single Node.js 24 function in `api/router.js`. The function handles private orders, the team API and the optional demo store. It requires PostgreSQL. No user state is written to a function's local disk. The app uses URL fragments at the site root for shared links, so keep the root path and avoid link trackers.

## Prepare the database

1. Use a dedicated Neon PostgreSQL 17 database. Keep the function near the database region. For a database in AWS Northern Virginia use Vercel's Washington, D.C. region. Use a separate database or branch for previews. Never give untrusted builds access to production credentials.
2. Install Node.js 24.10 or newer in the 24.x line and run `npm ci`. For a new installation or a schema upgrade, back up the database, supply the direct owner URL as `DATABASE_URL_UNPOOLED` in a secure local shell and run `npm run db:migrate`. This applies the [base schema](../migrations/001_initial.sql) and [fulfillment table](../migrations/002_fulfillment.sql) in a transaction and can be repeated. Keep the owner secret out of the website and builds.
3. In Neon use a dedicated read/write role scoped to the `mintshade` schema, such as `mintshade_app`. It needs table access and sequence usage. Grant SELECT, INSERT and UPDATE on the new fulfillment table before switching to the new release. Choose that role and database in **Connect**, enable pooling and copy its URL to the server-only `DATABASE_URL` secret. Keep TLS enabled. The runtime verifies the remote certificate and uses transaction-scoped locks, compatible with transaction pooling.
4. From a trusted machine with the runtime secret exported, run `npm run db:check`. This checks a transaction, advisory lock, all nine tables and both sequences without inspecting customer data. Run `npm run test:neon` for an additional temporary-table invoice exercise using the runtime role. The Neon driver uses secure WebSockets. Other PostgreSQL hosts use node-postgres. It uses the same connection code as the service.

## Website settings

| Variable | Scope | Purpose |
| --- | --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Server secret | Connect a private Vercel Blob store for encrypted product files. Use separate storage for testing. |
| `STORE_BYTE_BUDGET` | Server | Optional total byte limit for original uploads. Defaults to 850,000,000. |
| `DATABASE_URL` | Server secret | Pooled URL for the application role. Missing configuration fails closed. |
| `PUBLIC_ORIGIN` | Server | Exact public HTTPS origin, no path. Leave unset to use the request origin on a changing preview domain. |
| `VITE_LIVE_ONLY=1` | Build and runtime | Use the merchant wallet from Launch app and disable simulated commerce. |
| `ENABLE_DEMO=0` | Server | Keep the demo store API disabled on public sites. |
| `VITE_PRIVY_APP_ID` | Public build setting | Optional Privy application ID for email login and embedded wallets. Configure the same allowed origins and BNB Chain in Privy. Without it use an injected wallet. |
| `VITE_BSC_RPC` | Public build setting | Optional browser-accessible BNB Chain mainnet RPC. Never include a secret API key. |
| `VITE_PUBLIC_APP_URL` | Public build setting | Optional trusted web origin for links from the native app. |

The values in `.env.example` support local development. Vite embeds all used `VITE_` values in the browser. Keep the database URLs in server-only settings. The command-line scripts read exported variables. For a local ignored environment file use `node --env-file=.env.local scripts/check-db.mjs` and `node --env-file=.env.local server/start.mjs`. Use a separate test database for local writes.

## Verify locally

- `npm run build:vercel` retrieves missing proof files, verifies them against the SDK manifest, checks TypeScript and writes `dist/`. No database connection or remote deployment is needed.
- Run `npm test` after the default build with Chromium installed. Set `CHROME_PATH` if needed. The demo browser tests expect the default local build with the demo enabled.
- For `npm run test:postgres`, export `TEST_DATABASE_URL` for **loopback PostgreSQL only**, without query parameters. Use a local user with permission to create databases. This starts an isolated, randomly named database, applies the schema twice, checks import safety, tests concurrent clients and runs browser flows against the Web handlers. It removes only its own test database. Use `npm run test:postgres -- --services-only` to omit browser tests.
- For the public configuration also build with `VITE_LIVE_ONLY=1 npm run build:vercel`. Use `VITE_LIVE_ONLY=1 node tests/production.mjs wallet` for an isolated login and recovery check. Run `ENABLE_DEMO=0 npm start` with a test database and check login, the team API and private links. In a browser, keep the same origin across creation, payment and delivery.

## Optional one-time SQLite transfer

The legacy importer supports databases created before the six product types were introduced. Keep new fulfillment records and encrypted file objects together when moving a store. Stop local writers and take a consistent backup of the service databases, including any outstanding SQLite WAL data. Use the direct owner connection to an empty, migrated destination. Run `npm run db:import -- /path/to/backup` for a dry run. It opens the source read-only, locks the destination tables, checks for existing rows, attempts all inserts and rolls back. Compare the counts and then append `--apply` to commit. Demo data is skipped unless `--include-demo` is explicitly added. Use that option only in an isolated demo environment. Keep the original backup for recovery. Wallet keys, browser state and encrypted wallet backups are separate.

## Release checks

When release is authorized, use the project root and the settings in `vercel.json` with Node.js 24. The build does not run migrations. Protect preview access, enforce request limits, restrict access to deployment logs and test database restore. Avoid recording request bodies, tokens or private links. Confirm your plan permits the intended usage before commercial launch.

Check allowed origins and login with the chosen wallet. Verify a private request on two separate clients, rejection of an unrelated receipt, successful merchant reconciliation, one-time delivery and retrieval after reconnecting. The server stores credential hashes, order state, timing, opaque references and encrypted delivery. The merchant client verifies the note and receipt and must be available to release goods. Team sync and demo data have separate disclosure rules. Keep files within the app limits and Vercel's function payload limit. Review [verification scope](checks.md) before using funds.
