# Mintshade

Private stablecoin payments for small businesses. This is an experimental BNB Chain integration and a local commerce demo. Use sample data in the demo. Do not entrust this build with production funds.

[Open Mintshade](https://mintshade.vercel.app) · [Production checks](docs/checks.md)

## Features

[Vercel and Neon](docs/vercel.md) · [Merchant guide](docs/merchant.md) · [Invoice operations](docs/settlement.md) · [Team API](API.md) · [Android and iOS](mobile/README.md)

Mintshade combines a shielded payment request with a merchant-side check of the incoming note and chain receipt before fulfillment. The live workspace adds reusable product checkouts, customer records, recurring drafts, payout queues, partial refunds, reports, treasury planning, Mintshade Copilot and Privacy Center. The public demo store uses sample money. Each private sale uses a separate live request.

## Start locally

Use Node.js 24.10 or newer and npm. The browser client is React and TypeScript. The Vercel function requires PostgreSQL. Local Node, Vite development and preview servers use PostgreSQL when DATABASE_URL is exported and otherwise use SQLite in .local/.

```sh
npm ci
npm run circuits
npm run build
npm start
```

Open [localhost on port 3000](http://localhost:3000). The standalone Node server binds to loopback. Set PORT to change the port. Use the URL it prints. For development use `npm run dev`. Use localhost or HTTPS for the wallet, Web Crypto and clipboard. Serving the static bundle alone omits the private order and demo store services. Run on localhost for development. Do not expose the Vite server publicly.

The homepage at `/` links to the live dapp at `/#app`. Use `/#wallet` for the wallet, `/#team` for the team console and `/#demo` for the simulated local workspace when demo mode is enabled. Existing `/#pay/…` links open directly in checkout.

The source archive includes the four sets of proof files. A fresh checkout needs `npm run circuits` for the larger transfer files. It checks SHA-256 hashes against the installed SDK manifest before saving files. The build repeats these checks. Never substitute unverified proof files. The script retrieves missing artifacts from the [upstream circuit builds](https://github.com/0xbow-io/privacy-pools-v2-monorepo/tree/main/packages/circuits/build). The npm lockfile pins the tested SDK. The checked-in npm configuration handles optional peer conflicts in the embedded wallet dependencies.

## Vercel and Neon PostgreSQL

Follow the [setup and migration guide](docs/vercel.md) for connection roles, environment settings, safe import of existing service records and release checks. Use `npm run build:vercel` to build locally with the same proof-file checks as the hosted build. Provision the database once with `npm run db:migrate` using a direct migration connection. Use the pooled application URL with `npm run db:check`. A dedicated PostgreSQL suite is available via `npm run test:postgres` with a local maintenance database.

For a shared pilot build with `VITE_LIVE_ONLY=1` and set `ENABLE_DEMO=0` on the server. Use the app at the root of an HTTPS origin. Keep database credentials server-side. Limit traffic, avoid logging credentials or bodies, restrict database access and test backups. Serve native association files separately as described in the mobile guide. No domain or credentials are bundled.

If the wallet says **Sync to check**, an empty local note list has not yet been synchronized. Use **Sync notes** before relying on balances. If the network is unavailable, retry the sync after connectivity returns. Do not resend a payment to resolve an uncertain status.

## Test the invoice workflow without a funded wallet

Run these commands after installation from the project root. The browser tests use Chromium. Set `CHROME_PATH` to the local binary if needed.

```sh
npm run test:orders
npm run test:transfer
npm run verify:invoice
npm run verify:relay
```

The first two commands run offline. The invoice verification command uses read-only BNB Smart Chain RPC calls and accepts a `BSC_RPC` override. The relay check obtains signed public quotes for transfers and withdrawals without submitting a payment. Invoice verification obtains a live PPRouter quote for a 39 USDT invoice. The browser test creates that request, uses SDK `prepareFulfillPaymentRequest` on a synthetic 50 ppUSDT note, checks the proof locally and sends the proof and its nine public inputs to the active transfer verifier by `eth_call`. A simulated receipt with an unrelated commitment must fail. The matching simulated receipt enables release of the encrypted file. The buyer reopens the link and checks the download against the original file. A second request for the same amount remains open.

The browser test uses an isolated test build and temporary SQLite service. Signing, registration, note membership, screening, submission, chain events and receipts are fixtures. The offline variant also stubs pricing. The SDK processes a signed synthetic 0.025 ppUSDT relay fee, generates the proof, encrypts the notes, discovers the recipient payment and reconciles the request. The test adapter is excluded from the shipped application. There is no live relay, proof of real pool membership, payment transaction or money movement in this test.

The read-only run quoted 38.750915900823935957 ppUSDT at block [141229893](https://bscscan.com/block/141229893). The [active 1×2 verifier](https://bscscan.com/address/0x2b77560931C0E502e07a1Ed6deEa6595C49b78d4) accepted that checkout proof at block [141229946](https://bscscan.com/block/141229946). These values are historical. Each new run discovers the verifier and quote again. The [recorded check](docs/verification.json) distinguishes simulated transaction data from live reads.

## Choose how to pay and receive

Open **Treasury → Invoice defaults** or choose payment options when quoting a new invoice. Select the preferred balance and enable **Let buyers pay with standard USDT too** for a two-method checkout. Standard USDT is selected first on these links. Enabling it shares the merchant wallet with every link holder. Existing private links remain private-only.

| Buyer uses | Merchant prefers | Settlement on BNB Smart Chain |
|---|---|---|
| USDT | USDT | Direct, public BEP-20 transfer to the signed recipient |
| USDT | Private USDT | Public receipt first. Merchant reviews a batch deposit in Treasury to get screened ppUSDT shares |
| Private USDT | USDT | Shielded receipt first. Merchant reviews redemption of that exact note in Treasury |
| Private USDT | Private USDT | Relayed pool transfer to a shielded ppUSDT note |

Mixed routes require a separate merchant confirmation and BNB for gas. Delivery follows verified payment, independent of conversion. The merchant needs registration for pool operations. Deposits must buy at least 10 shares. Shares have a variable USDT redemption value. See [invoice operations](docs/settlement.md) for verification, disclosure and recovery limits.

## Selling through Products

Open **Launch app → Products** (on a phone, **More → Products**). Pick a type, fill in the product name, merchant and USDT price, review the payment options, create a quote and use **Back up & share**. Send a fresh private link to each buyer. To reuse an item choose **New checkout**. The demo shop is separate.

| Type | What to expect |
| --- | --- |
| Digital download | Attach one document, ZIP, image, design, audio or video file up to 104,857,600 bytes. For bundles, upload a ZIP. Finish the encrypted upload on the original device. |
| License key | Paste up to 100 distinct keys, one per line. Each new order reserves the next unused key. The merchant wallet releases it after verifying payment. |
| Access link | Use an HTTPS URL. A buyer can copy or open it after verification. That site controls access and may see the buyer’s IP address. |
| Service | The buyer supplies a contact and brief. Deliver the work, then mark it complete. |
| Physical product | Set total stock and include shipping in the price. Each checkout reserves one item. Read the encrypted address and record a shipment with optional tracking. Arrange shipping yourself. |
| Donation | Accept the suggested amount or review a donor’s request for a different amount. Issue a new signed quote on the same link before they pay. |

Keys and stock are held while a checkout is outstanding. Expired quotes can be refreshed or canceled to release inventory. Never reuse a reserved payment attempt. After creating a product, keep a current encrypted backup. Browser file delivery works on desktop and mobile. The existing Android test shell directs buyers to their browser for large downloads.

### Encrypted storage setup

Run `npm run db:migrate` with the schema owner, grant the runtime role SELECT, INSERT and UPDATE on `mintshade.fulfillment`, and run `npm run db:check`. Connect a **private** Vercel Blob store with server-only `BLOB_READ_WRITE_TOKEN`. Development defaults to local encrypted chunks. On Vercel a missing token never falls back to local storage. `STORE_BYTE_BUDGET` defaults to 850,000,000 bytes for original file allocations across the pilot. Repeated sales reuse the original encrypted data. Monitor capacity and traffic, rate-limit the order endpoint and arrange retention before opening public registration. Unfinished uploads count toward the budget. There is no automatic purge of customer files.

Files are encrypted in the browser with a fresh key and independent AES-GCM authentication for each 3,000,000-byte part. Downloads require the buyer credential and a delivered order. Browser backups include keys and references for these uploads, not a second copy of the file. Keep originals. The service can observe size, order state, timing, repeated asset references and fulfillment mode. Customer details use a per-order merchant public key and are sent encrypted when the buyer confirms, before the transaction is submitted. A canceled wallet prompt may leave those details with the merchant. Anyone holding the checkout link can collect the purchased item after delivery. Only the merchant can decrypt the buyer’s shipping address or brief.

Use `node tests/products.mjs --max` after a build for an isolated full-size transfer with simulated receipts. `node tests/products-ui.mjs` exercises the editors with a disposable signer and blocks transactions. Never use a funded account for these tests.

## Private invoice workflow

Use two separate browser profiles on the same origin and a compatible wallet in each. This flow targets **BNB Chain mainnet**. Creating a request requires a wallet signature but no on-chain payment. Registration, funding, transfers and redemption can move real funds. This prototype has not been independently audited. Use the offline checks above for evaluation.

1. Select **New private invoice** in Overview, Payments or Store. Set the merchant name, description and USDT price. Choose manual delivery or attach a supported file up to 100 MB. The direct form keeps these details out of the demo shop. A demo product can also supply a price and title, with manual fulfillment only. Never attach confidential files to public demo listings.
2. Open the live wallet, connect, and select **Get live quote**. The app reads ppUSDT previewDeposit and PPRouter quoteWithdraw at one block. It fixes the number of yield-bearing shares for at most ten minutes. An invoice price, a share amount, relay fees and eventual redemption value are different quantities. Review all of them.
3. Create the request. Use **Back up & share**, choose a strong unique password, and confirm the encrypted JSON downloaded successfully before sharing. The backup includes wallet notes, payment request secrets, encrypted order records, order access credentials, legacy attachments and the keys to hosted files. Keep originals separately. Keep a new backup after each change. Reopen **Private orders** using the same origin and wallet. Use **Recovery** on a fresh profile with the original signer and password to restore. A wallet signature alone cannot restore the private request slots. Older links without a deadline and order credentials must be reissued.
4. Send the private link to one buyer over a trusted channel. A localhost link works only on that computer. Cross-device checkout requires the same private order service and client on a trusted HTTPS origin. The merchant name is self-reported. Check it and the order code separately. A modified link will fail the server digest check.
5. For private payments, a buyer needs a registered account and one screened note sufficient for the full amount plus relay fees. Registration does not pay an invoice. Sync notes before review. Funding from public USDT through Earn is a separate public, yield-bearing operation. Fund and finish screening before requesting a short-lived quote. Review and confirm the relay payment only once.
6. Open **Private orders → Sync & verify payments**. The merchant wallet discovers the encrypted note. The application checks request ID, ownership, slot, asset, exact amount, commitment, note status and the absence of attribution to another request. It verifies the BNB receipt, pool address, event tag, actual transfer output and three confirmations including the mined block. The latest block hash must match the receipt’s block at its height. If the note is still pending, sync later. A submitted status or buyer screenshot cannot release a file.
7. Once verified, the merchant client releases the encrypted delivery. The buyer can return to the same link to retrieve it. For a manual service, provide the service first and select **Confirm manual delivery**. That button records fulfillment. It cannot perform the service itself.

### Order safety and recovery

The server in `server/private.mjs` tracks an opaque order code, hashed credentials, an invoice digest, deadline, state, attempt hash, optional encrypted public transaction reference and encrypted delivery in PostgreSQL (offline default `.local/private.db`). It trusts the authorized merchant client’s verification. It does not independently hold wallet keys or run a chain indexer. The buyer submits a claim only. File encryption uses Web Crypto AES-GCM with a fresh IV and a key derived separately from the buyer API credential. The order URL fragment includes a secret for retrieving the file. **Anyone holding the link can collect it.** Avoid link analytics and never post it publicly.

An atomic reservation prevents two app sessions from submitting the same order. An unreserved expired quote can be renewed from Orders with the original link. Canceled requests stay closed. A reserved attempt stays locked through expiry because a submission might still settle. If the relay times out, inspect the payer history and sync the merchant before investigating a replacement. Payments to a closed invoice require manual review. These controls cover this service only. The protocol does not enforce single use of an off-chain request by other clients. Back up the private database separately and protect local browser storage. Storage quota, service loss and lost credentials can prevent recovery. The prototype lacks production identity verification, abuse controls and a device-independent order history.

## Try a separate demo store sale

1. Open Store and publish a product with manual delivery or a small sample file. The default store identity can be edited in Settings.
2. Select Share and open the checkout in another browser on the same host. Simulate a payment. An invoice accepts one payment and a product can start multiple orders. If the link points to localhost it works only on that computer.
3. Open Store → Orders. A simulated file sale unlocks a download. Manual orders have a delivery action. A refund records the reverse entry. The merchant view polls every eight seconds.
4. Try Payments, Payroll, Swap and Earn. These and the balance history on the Overview screen use simulated data. Wallet → Verify sample proof runs actual SDK proving and verification on synthetic native-asset deposit inputs, entirely on the device.

The local demo uses browser storage and a device-held owner token. Published demo listings, orders and files are held in the selected database (offline default `.local/store.db`). The owner token authorizes store changes. Clearing device storage loses owner access. This local service permits simulated purchases, has no merchant identity verification or production file protection, and must stay off the public internet. Do not upload private goods or real customer records. Mobile demo data stays on the device and supports local checkout preview only.

## Verify a proof on BNB Chain without spending funds

In Wallet choose **Verify sample proof**, then **Check on BNB Chain**. The first step runs locally. The second sends only the synthetic proof and public inputs to an RPC provider. Use `npm run verify:bnb` to run the same verification from a terminal. Set BSC_RPC to override that command's public RPC if needed.

The check reads the active deposit verifier from PoolVault and calls verifyProof at the same block. The verifier can change when the protocol rotates keys. At BNB Chain block [141210373](https://bscscan.com/block/141210373), the [active verifier](https://bscscan.com/address/0x60969D067270ea8538aE83344d941a57e30E11C9) accepted a fresh SDK proof in a read-only call. The older verifier address in the deployment guide rejected a sample proof. This is a circuit interoperability check. No transaction, deposit, association-set approval or settlement is implied.

## Real wallet workspace

The hosted merchant build opens directly at sign-in. In the local demo, choose Connect wallet. An injected EIP-1193 wallet or separately configured embedded wallet is required. There is no server signer. No account is funded by this app. The prototype is unaudited.

- Configure `.env.local` from `.env.example` as needed and rebuild. Set `VITE_BSC_RPC` to a trusted HTTPS BNB Chain RPC with historical logs. Browser reads default to BlockRazor and fall back to Pocket Network on a provider error. A different configured endpoint is used on its own. RPC operators can observe network metadata and public chain queries, including addresses. Public services may rate-limit or lack sufficient history. All VITE values are public. Do not supply secret keys.
- `VITE_PRIVY_APP_ID` enables the optional email flow. Configure the app's allowed origins, email authentication, embedded Ethereum wallets and BNB Chain support with the provider. Test repeatable EIP-712 signatures, recovery and iframe behaviour on each platform before funding. This route requires separate provider credentials and has not been verified with a real account. A browser extension is not injected into a native web view.
- `VITE_PUBLIC_APP_URL` optionally provides a trusted HTTPS web address for the mobile shell. Use the browser client for cross-device private invoices and downloads.
- The wallet signs twice on first use to check deterministic recovery. It signs the standard secret-derivation payload for an unrotated account at index zero. Use a compatible deterministic signer. The signature gives access to sensitive protocol keys. Never share it. Locking closes the session. A local fingerprint still checks for a changed signer at the next login. Its key uses a pseudonymous address hash, which can be matched against a known address. Encrypted SDK, merchant and order records stay available for recovery. Existing records migrate on sign-in, so close older tabs before unlocking an updated build. Keep your backup. The app uses encrypted local SDK storage. Use Recovery to export a sealed backup in a browser, particularly after creating requests. Protect the password separately. Backup format mintshade-2 includes the encrypted local order records, merchant identity, attachments and business book. Recovery accepts older mintshade-1 exports. It does not include the server database or the demo store. Do not clear app data or uninstall without verified recovery.
- Mainnet registration needs two public transactions. A native deposit is public and may require screening before spending. The documented minimum is 0.02 BNB. Use Sync notes to check state. The attached proof files support single-input spends with one to three outputs. Multi-note consolidation, key rotation and emergency exits are outside this build.
- Open **Earn → Add USDT** to fund private shares. Received ppUSDT already participates in variable yield. The deposit uses a USDT budget, capped approvals and router slippage controls to acquire Aave-backed ppUSDT shares. Yield is variable and principal is at risk. Withdraw sends the selected token as-is. **Earn → Redeem to USDT** uses one active note at a time. Max selects the largest active note after sync. This prepares a direct public PPRouter withdrawal to underlying USDT with a 0.5% minimum-output tolerance and requires BNB gas. Sender, recipient and amount are public. The Swap path is a shielded BNB exit to public USDT. The funded flows remain unverified.
- Wallet → Request also supports a standalone BNB or ppUSDT payment for an exact token amount. The SDK default deadline is seven days. A USDT-priced private invoice has a shorter quote deadline. Raw payment links omit wallet recovery keys.
- A payment link is sensitive. It exposes the amount, token, matching data and any optional title to the link holder. The seller signature binds the title to the seller key. Independently verify the merchant before trusting a new fingerprint. The title is never sent to the pool. A public tag alone cannot establish payment. A relayed in-pool transfer shields the parties and transfer amount from public chain observers. Timing, note counts, network metadata, public deposits and exits can still reveal relationships. RPCs, identity providers, relayers and quote providers see different metadata. A transaction hash alone does not prove what a merchant sold.
- If sending times out, check the wallet and chain before retrying. The app uses the hosted service to protect against duplicate submissions of private invoices. Signed fees are checked locally with EIP-712. The trusted transfer processor is the relayer signer. Withdrawals use the relay contract and swaps use RelaySwaps. Direct wallet operations are separate. There is no independent security review.

## Chain and contracts

No custom contracts were deployed. The app targets chain 56 and uses [Privacy Pools v2 on BNB Chain](https://docs.privacypools.com/deployments/bnb) via [the TypeScript SDK](https://www.npmjs.com/package/@0xbow/privacy-pools-v2-sdk). See `src/pool.ts` for addresses, the relay configuration and the derivation payload. Verify these against current deployment information before use.

| Contract | Address |
| --- | --- |
| PoolVault | 0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed |
| Entrypoint | 0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3 |
| Keystore | 0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71 |
| ASPRegistry | 0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0 |
| PrivacyPoolRelay | 0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461 |
| RelaySwaps | 0xd0395c08DD8eA7671a7A65bDca8E473e8E8260a8 |
| ppUSDT | 0x6C17bE9c864254CA4b2d36223f31AdE94B4d64c2 |
| PPRouter | 0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16 |

## Mobile

**Install from the website.** Open **Download app** or visit `/#mobile`. Android users can download the [React Native test build](mobile/native/README.md) for ARM phones running Android 7 or later. Check the versioned APK with `cd public/downloads && sha256sum -c Mintshade-0.2.1-Android-test.apk.sha256`. This package is signed with a dedicated test key. It uses the live mainnet website and needs physical device testing. iPhone users can open `/#app` in Safari, tap Share and choose Add to Home Screen. The iOS option installs the web app. There is no native iOS release yet.

The site serves a single versioned test APK and checksum. To update it, verify the signature against the previous release and assetlinks.json, then update the paths in both ignore files, the landing page, the download test and these instructions. Keep signing keys out of the repository.

### Legacy bundled shells

These earlier Android and iOS clients use the bundled web client. Build the client before packaging either platform. Demo purchases, account balances and payroll are local simulations. Browser downloads and extension integrations may be unavailable inside a native shell. The debug package is for evaluation only.

**Android.** Install JDK 21, Android platform 35 and build tools 35.0.0. Set ANDROID_HOME, then run `npm run android`. The build script also accepts BUILD_TOOLS, ANDROID_JAR and ECJ_JAR overrides. It creates a local debug signing key outside tracked files and verifies the APK at `build/android/Mintshade-debug.apk`. Use a recent System WebView on Android 8 or later. Never distribute a release signed with a debug key.

**iOS.** Open `mobile/ios/Mintshade.xcodeproj` on a Mac with Xcode 16 or later. The project embeds the root dist folder. Select a signing team and unique bundle identifier. Test on an iOS 16+ simulator and device, then use Product → Archive and Distribute App with an appropriate provisioning profile to export an IPA. The Swift project has not been compiled or signed on Linux.

## Tests

Run `npm run build` followed by `npm test`. The suite creates isolated loopback HTTP services and temporary databases. The suite includes the order tests and separate demo, wallet and phone-size Chromium checks against the production bundle. Set `BASE_URL` if needed. The wallet smoke test uses a disposable signer and intercepted RPC and screening responses, prepares a real deposit proof, and verifies request recovery without broadcasting. Team membership, publication, revocation, Copilot, privacy checks, encrypted merchant storage and native export logic are also covered. Native wallet login, physical-device testing and funded chain settlement remain outstanding.
