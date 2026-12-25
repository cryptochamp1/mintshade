# Verification scope

The project includes the application and reproducible tests. Use a disposable browser profile with sample data. All wallet confirmations in the automated tests run against test signers or synthetic adapters. The tests never send a real transaction.

| Check | Evidence | Limit |
| --- | --- | --- |
| `npm run build` | SDK proof-file integrity verification, TypeScript and Vite production bundle | The SDK bundle is large. Measure first use on target handsets. |
| `npm run db:check` | Server database connection, transaction locks and schema privileges | No customer data read |
| `npm run test:neon` | Order service with two temporary PostgreSQL tables, wrong permissions, duplicate attempts and payload retrieval | One session, synthetic order, no funds |
| `npm run test:postgres` | Local PostgreSQL migration, backup import, concurrency, SDK and browser flows through Vercel handlers | Loopback database and synthetic settlement |
| `npm run test:unit` | Tests across SDK requests, signatures, settlement, duplicate attempts, renewal, backups, contact storage, refund limits, schedules, team authorization, Copilot and mobile bridge behavior | Synthetic profiles and native bridge stubs |
| `node tests/private-flow.mjs` | Two Chromium sessions, valid and invalid receipts, file and manual delivery, recurring billing, product reuse, refund and payroll checks, reports, reserve planning and recovery | Real SDK proofs with test notes, simulated chain and relay |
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
