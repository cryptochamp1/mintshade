# Verification scope

The project includes the application and reproducible tests. Use a disposable browser profile with sample data. All wallet confirmations in the automated tests run against test signers or synthetic adapters. The tests never send a real transaction.

| Check | Evidence | Limit |
| --- | --- | --- |
| `npm run build` | SDK proof-file integrity verification, TypeScript and Vite production bundle | The SDK bundle is large. Measure first use on target handsets. |
| `npm run db:check` | Server database connection, transaction locks and schema privileges | No customer data read |
| `npm run test:neon` | Order service with three temporary PostgreSQL tables, wrong permissions, duplicate attempts and payload retrieval | One session, synthetic order, no funds |
| `npm run test:postgres` | Local PostgreSQL migration, backup import, concurrency, SDK and browser flows through Vercel handlers | Loopback database and synthetic settlement |
| `npm run test:unit` | Tests across SDK requests, signatures, settlement, duplicate attempts, renewal, backups, contact storage, refund limits, schedules, team authorization, Copilot and mobile bridge behavior | Synthetic profiles and native bridge stubs |
| `node tests/private-flow.mjs` | Two Chromium sessions, valid and invalid receipts, file and manual delivery, recurring billing, product reuse, refund and payroll checks, reports, reserve planning and recovery | Real SDK proofs with test notes, simulated chain and relay |
| `node tests/products.mjs --max` | Six signed checkouts, duplicate keys, stock, buyer privacy, quote replacement, verification guards, upload retry, full-size download and checksum | Uses fixture receipts and an isolated store. The optional `--live` flag writes synthetic orders and encrypted files to production. |
| `node tests/products-ui.mjs` | All six merchant editors at 320, 390, 768 and 1440 pixels | Disposable browser signer, no payments. The optional `--live` flag loads the deployed website. |
| `node tests/copilot-ui.mjs` | Local draft creation, privacy checks, mobile layouts, team roles, publication and revocation | Browser LanguageModel mocked where present |
| `node tests/production.mjs` | Built assets and local API, browser wallet request and deposit proof, protected links, demo commerce, mobile checks | Disposable signer, intercepted RPC and local Chromium |
| `CHECK_BNB_LOGIN=1 VITE_LIVE_ONLY=1 node tests/production.mjs wallet` | Browser keystore reads on BNB Chain and sign-out against a wallet-first build | Temporary signer, no transaction. Use a public RPC and a disposable profile. |
| `npm run verify:relay` | Public signed transfer and withdrawal fee quotes checked against the configured deployment | Quotes only |
| `npm run verify:invoice` | PPRouter price, SDK transfer proof and a read-only call to the active BNB verifier | No pool membership or funded settlement. See [recorded result](verification.json). |
| `npm run android` | Debug APK, signing verification and bundled assets | No installation or physical device test |

## Remaining release checks

- Deploy to an audited HTTPS origin with durable server storage, ingress rate limits, tested restore procedures and trusted access management. The default Android and iOS builds use bundled pages and cannot provide a shared order service.
- Configure the actual Privy application, verify allowed origins, repeatable wallet signatures, relogin and account recovery on every supported client. No provider billing or account eligibility is assumed.
- Use separately authorized test funds and an approved release environment for a real payment, merchant synchronization, fee accounting, delivery and independent receipt checks. Funded swaps, withdrawals, yield, refunds and payroll also need dedicated validation. No new contracts were deployed.
- Test the Android app and compile, sign and test iOS in Xcode. Check native links, file pickers, backup recovery, blocked permissions and interruption handling on devices.
- Complete an independent security review before accepting customer funds. The included walkthrough demonstrates the test flow. It is not evidence of a mainnet payment.

### Release recovery and recurring invoices

Run `node tests/production.mjs release` after building. The browser test blocks a hashed wallet module across one and two page loads, checks the single automatic reload and manual recovery, preserves an inert payment fragment and validates the branded 404. A tab still running older code needs one manual reload to receive this update. Keep the full checkout link intact.

With a live-only build, run `VITE_LIVE_ONLY=1 CHECK_BNB_LOGIN=1 node tests/production.mjs wallet` for the read-only BNB check and recurring schedule smoke test. It uses an ephemeral signer, a synthetic customer and an isolated browser profile. It reviews a draft without issuing an invoice. Set `BASE_URL` to the production origin to repeat the checks on the deployed client.

Add `CHECK_BNB_BACKUP=1` to the read-only wallet test to simulate primary RPC failure and exercise real backup contract calls, the yield quote and redemption form. This does not validate historical note discovery. The public providers restrict log ranges. Verify full sync with the intended RPC before funding.

### Earn and wallet navigation

The live wallet has six actions. Open **Earn** to add public USDT or redeem private ppUSDT. Confirm both Treasury entry points and the link on the advanced ppUSDT withdrawal form. Switching directions clears both inputs. An unsynced balance should say **Sync to check**, and masking should hide the balance and the note limit. Rates and before-fee estimates are informational. Never approve an operation during a read-only test.

After a live-only build, use `VITE_LIVE_ONLY=1 CHECK_BNB_LOGIN=1 CHECK_TOUCH=1 CHECK_EMPTY_SYNC=1 node tests/production.mjs wallet` to exercise the responsive interface with touch emulation, rate reads and a disposable empty account. The optional sync flag allows public GET requests to the association set provider. Set `BASE_URL=https://mintshade.vercel.app` to check the deployed build. The browser signer rejects transaction methods. Use `npm run test:orders` for the fully isolated review dialogs, single-note limit and return to buyer checkout.
