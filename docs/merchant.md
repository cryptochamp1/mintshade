# Mintshade merchant guide

## Workspaces

Choose **Launch app** and sign in by email or browser wallet. On **Overview**, start an invoice, create a checkout, or open a recent order. The total covers verified and delivered invoices with USDT prices, before fees and refunds. It is separate from the wallet balance. The eye hides balances and overview amounts. Use **Lock & exit** before sharing your screen or leaving your device.

Desktop navigation groups the workspace, finance and tools. On phones, use the bottom bar for Overview, Orders, Wallet and Copilot. **More** opens the other destinations, including Privacy Center, Backup & recovery and Lock & exit. The local demo build also includes sample data. Choose **Business → Open business dashboard** from that demo to enter the live workspace.

The wallet opens at `/#app`. Other direct routes are `/#wallet`, `/#business` and `/#team`. Invoice links open an isolated checkout with no demo-store session.

A live merchant unlocks with a deterministic EVM signer. The app checks two repeat signatures on the first login and checks subsequent sessions against that wallet's stored fingerprint. Protect the wallet, profile, secrets and credentials. A person controlling the browser or origin can see information when it is unlocked. Lock and exit after use. Log back in with the original signer. A five-minute visibility timer locks an idle hidden wallet outside active operations. Background timers can be delayed.

## Products, invoices and customers

- Choose **Products** (under **More** on mobile) or **Copilot → Store writer**. Pick a digital download, license key, access link, service, physical product or donation. Enter your merchant name, product title and USDT price. See [product setup](../README.md#selling-through-products) for fulfillment and inventory rules. **New checkout** reuses the latest issued product settings and attached file, with a fresh single-use payment request. Per-buyer notes do not carry over. Product descriptions can be copied separately. The buyer sees the title, merchant, payment terms and delivery method.
- Choose **Customers** to save an alias, optional email and optional registered recipient address. Select **Invoice customer** to associate a new invoice. The contact stays out of the shared link. A private merchant note is visible only inside the merchant record and its backup. Always inspect a title for accidental names and identifiers.
- Open **Set up recurring invoice** for a weekly, monthly or quarterly schedule. Each due date offers a draft you must review. Creating the request advances the schedule. A January 31 schedule returns to March 31 after February. Pause the schedule before archiving the contact. The date is based on your device's local calendar. The selected due date is informational and differs from a share quote expiry.
- Reminders appear while the wallet is open. Opt in to generic local browser alerts where supported. Contact history provides a **Copy reminder** action for the intended buyer. No external messages or automatic debits occur.
- See [invoice operations](settlement.md) for verification, seller signatures, recovering an interrupted payment, quote refresh and file release. A one-time link is a bearer credential. Anyone with it can inspect the terms and fetch a delivered file. Avoid public listings containing such links.

## Payments, refunds and payroll

1. In **Customers**, add registered BNB Chain payout addresses. Verify each recipient out of band.
2. In **Payroll**, enter a unique pay run reference and the amounts in either ppUSDT shares or BNB. A blank skips a recipient. Check the per-run total, then queue the batch. Each transfer has its own proof, fee, recipient check and confirmation.
3. For a refund, use **Orders → Manage refund** on a verified or delivered sale. Obtain and independently confirm the registered destination with the buyer. A shielded transfer does not reveal the buyer's return address. Keep the refund in the original asset. The app reserves partial and full refunds against the original amount in integer token units. A refund cannot revoke a downloaded file.
4. **Review transfer** prepares a private SDK transfer. Inspect the address, amount and fee. Confirmation spends real funds. A durable intent is saved before sending. Only a successful relay receipt and confirmation of spent notes mark a payout confirmed. Retain the transaction record privately. A transfer can fail if a single note cannot cover the full amount with fees.
5. An interrupted submission stays locked as **Review required**. Check wallet and recipient records before any further action. An ambiguous payment has no automatic retry. Use one device for payout operations. Local duplicate detection cannot account for stale backups, a different device or transfers outside this app.

## Treasury and statements

Treasury reads the active encrypted note balances, the on-chain ppUSDT redemption quote and a variable annualized estimate derived from the current USDT supply rate and wrapper fee. Refresh before use. A reserve target is an advisory calculation against unresolved and queued ppUSDT payouts. It does not control the wallet or guarantee liquidity. Earn, redeem, swap and withdrawal have different public exposure, fees, slippage and contract risks. Read the confirmation before signing.

Reports separate quantities by token. They show collected invoice face values in USDT, refunds and payroll in the original asset and net amounts before fees. Month filters use the most recent status update in local time. This ledger omits unrelated wallet activity and unrealized yield. It is unsuitable as a complete tax or audited profit statement. Exports and printed statements contain plaintext amounts and references. Turn off masking only when safe.

## Copilot and Privacy Center

Copilot uses an offline intent classifier, typed parsers, local query logic and templates. Billing messages become editable drafts. Ambiguous amounts need review. Store writer supports several languages and can use a browser's optional on-device LanguageModel API with fixed menu terms. Lower-capability browsers retain offline templates. No cloud AI account is required. Never enter credentials, wallet data or buyer links. Prompts are held in component memory. The optional browser feature is tested with a stub.

Business answers use only counts, numeric balances and order time, status and price. Copilot never receives transaction plans, order credentials or wallet keys. A deterministic treasury calculator uses the active shares available to the live wallet. The app's normal entry and confirmation screens remain necessary for any financial operation.

The Privacy Center explains each operation's visibility, offers a balance mask and links to recovery and order verification. The mask hides balance readouts. It does not make a shared screen safe for reviewing invoices, notes, recipients or confirmations.

## Operations and retention

- The encrypted business book and order metadata use device-local browser storage. New file uploads are encrypted in IndexedDB before publication to private storage. Keep the originals and finish the first upload from that device. Backups include the hosted file keys and references. Use **Backup & recovery** to create and check a password-protected export after each change. For incremental backups, keep the exact base file. On a clean device, queued entries from a backup default to review status to avoid accidental replay.
- The team service is separate. **Team & API** allows a merchant to opt into manually publishing a reduced snapshot. Publication exposes coarse order status and time to the server and scoped team readers. Revocation blocks future access. It cannot recall an export. Operators can propose drafts for review only. Read the [API guide](../API.md).
- Keep the merchant client available to verify payments and release purchases. Previously released files can be accessed while the merchant is offline. Keep a reliable HTTPS origin and back up the service database independently of wallet backups. The native bundled clients do not host that service.
