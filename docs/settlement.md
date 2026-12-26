# Private invoice operations

## Standard and private USDT

A new priced invoice can accept two funding sources. The merchant opts into sharing the receiving address and chooses the preferred balance. Both choices are signed and preserved on renewal. With only private checkout enabled, the seller can still redeem the received shares for USDT. Direct BNB and exact-share requests retain their original payment method.

- **Standard USDT** uses the connected BNB Chain wallet or the email wallet without pool registration. The payer needs USDT and BNB. Check both addresses, amount and estimated gas before confirming. The transfer carries a 32-byte digest of the exact signed quote after the ordinary transfer arguments. Use checkout to preserve this reference. A plain wallet transfer cannot fulfill an invoice. A compatible wallet must preserve calldata. The sender, recipient, amount, reference and transaction time are public. Link holders can associate the reference with the order.
- **Private USDT** uses an active ppUSDT note. The payer needs a registered wallet and enough in one note to cover the quote and relay fee. On a dual-method invoice, anyone with the link can see the merchant wallet even when paying privately. The in-pool payment keeps the on-chain payer and amount shielded. Public entry or exit, metadata and timing can correlate activity.
- **Verification** runs on the merchant client. The order service stores an encrypted reference for a standard transfer. The presence of an envelope can distinguish standard from private submissions. The merchant checks chain 56, token, zero BNB value, exact calldata and signed recipient, sender, successful receipt, exact Transfer log, canonical block and three confirmations. A submission alone never releases a file. Recovery on the original device can attach a missing standard transfer hash after chain verification. A canceled wallet prompt can leave the order reserved. Check both histories and resolve it with the seller before arranging a new invoice.
- **Conversion** is optional after payment. Treasury groups verified standard receipts with a private preference into a merchant-signed yield deposit. If below the 10-share minimum, wait for additional receipts. Private receipts with a standard preference are redeemed one active note at a time to the merchant wallet. Public transfers remain public after deposit. Deposits require screening. Redemption exposes the receiving wallet and amount. Check gas, fees, slippage and the current quote. Review a fresh quote after two minutes.
- **Recovery** stores the conversion intent in the encrypted business book before a broadcast. If interrupted, check wallet history and sync before considering manual action. Use one device and a current backup. A restored older backup or another device can lack recent conversion records. Standard payments do not use the private refund queue. Reports show the original receipt currency.
- **Sync** uses the Privacy Pools v2 BNB event snapshot to initialize both SDK leaf caches. Mintshade reconstructs the state and keystore roots with the SDK and checks each against its BNB Chain contract before use. The SDK reads subsequent logs from the following block. If the snapshot is stale, incomplete or unavailable, wallet records remain accessible and the next spend review retries. Shared RPCs still refuse unbounded replays. Never repeat a payment because a note is missing.

Run `node tests/history-live.mjs` with Node 24 to check both caches and contract roots with a disposable signer. This read-only diagnostic checks membership proofs on public leaves. Only a wallet owner can confirm a spend preview for their own note.

## Issue and renew

1. Unlock the merchant wallet in the hosted app and create an invoice. Set the USDT total, an optional due date, and either manual delivery or a file. Private notes and customer references stay in the encrypted merchant record.
2. Review the ppUSDT share amount and quote deadline. The due date belongs to the invoice. The short-lived deadline belongs to this specific Privacy Pools v2 payment request. A private payer needs one eligible private note covering the payment and relay fee.
3. Create the request, then select **Back up & share**. Save the encrypted backup and keep its password separately. Send the payment link individually. Anyone holding the link can inspect the invoice and collect the delivery.
4. Use **Seller signature** to compare the displayed fingerprint with the buyer through a trusted second channel. The buyer can choose **Remember seller**. This pins a signing key for the store name on that browser. It establishes key continuity only. It cannot establish the real-world identity of a business. A changed key pauses checkout until the buyer reviews it.
5. When the quote expires, the buyer can request a fresh quote from the same page. The merchant selects **Refresh expired invoice**, reviews the new amount and saves a fresh backup. The original link loads the new signed quote. A stale page cannot reserve the old quote. Canceled, reserved and already paid orders cannot receive a new quote.

A renewal uses the existing order credentials and an owner-authorized replacement of the current quote digest. The server stores an encrypted replacement. The buyer checks signature, digest, price, title, delivery, due date, asset and store against the original terms. Earlier SDK requests remain in the merchant account for detecting late transfers. An expired checkout cannot invalidate a transfer already broadcast outside Mintshade. A detected payment against a superseded request requires manual review.

## Pay, verify and deliver

1. Check the seller, item, amount and expiry before preparing the transfer. **Confirm on BNB Chain** uses real funds. The order service serializes reservations using PostgreSQL transaction locks or a local SQLite transaction. A reservation allows one payment attempt and survives expiration.
2. A buyer interruption can leave the order reserved. **Do not pay twice.** On the same device, reopen the original link. If the transaction reference was saved, **Retry status update** resends the notification only. Otherwise check wallet history and ask the merchant to sync using the short reference. A reservation without a recorded transaction remains locked because a submission might still settle.
3. In **Orders**, select **Sync & verify payments**. The seller's unlocked client checks the SDK request and owned note, asset, amount, matching slot and unique commitment. It checks the BNB Smart Chain transaction receipt, expected pool events, canonical block and three confirmations. Screened notes still awaiting approval, inconsistent records and unconfirmed payments cannot release a delivery.
4. An eligible file is encrypted in the merchant browser and uploaded after verification. Keep the merchant wallet available to sync and release the file. Manual orders also require **Confirm manual delivery**. Buyers can return to the same private link for delivery.
5. A **Redacted receipt** includes the short reference, status, UTC calendar date and network. It omits the access link, transaction, wallet, merchant, product, amount and attachment. Use the downloaded summary when sharing a record. It carries no independent cryptographic payment proof.

**Enable order alerts** is optional. Supported browsers can display a generic local notification when an order needs verification or delivery, or a buyer requests a replacement quote. Alerts run only while that Orders view remains open. Mobile and background restrictions may delay or prevent them. Review **Needs attention** for the current queue. There is no remote push subscription or automatic background settlement.

## Recovery

The merchant browser encrypts order metadata locally and stores file ciphertext in IndexedDB. Loading an older order containing an inline file migrates the bytes into encrypted storage. The merchant signing key and SDK request secrets are recovery-critical. A wallet connection by itself cannot recreate every private request.

- Save a full encrypted backup after each important change. The current backup includes the SDK's sealed account, encrypted orders, signing identity, file ciphertext and business records. It requires the original wallet-derived key and a password of at least 14 characters.
- An incremental backup includes a current snapshot and new attachments. Select the exact full backup as its base and reuse that password. Keep both files. An incremental file cannot act as a base.
- Use backup verification before relying on a file. It checks the enclosing authenticated archive, wallet binding, order and signature consistency, attachment decryption, and the required base. Only a complete restore tests the SDK account import.
- Restore into a fresh browser profile using the original wallet and password. Older SDK-only backups cannot restore a merchant order or delivery file they never contained. After restoring, sync and compare pending activity with the latest records before authorizing payouts. An older backup cannot include later transfers.
- Keep the application's server database backed up separately. It contains current reservations, status and encrypted delivery envelopes. A client backup does not reconstruct the server's transaction history.

## Privacy boundaries

The hosted order service receives an opaque order identifier, authorization credentials in transit, digests, deadlines, status updates and encrypted envelopes. It stores credential hashes and can observe timing, connection metadata and payload sizes. Use HTTPS and avoid request logging of credentials. The URL fragment carries buyer access material. Protect browser history, screenshots, copied links and QR codes. Browser notifications disclose that Mintshade has activity. The seller signing key links invoices to one another for people holding those invoices.

An in-pool transfer shields the private payment amount and wallet pair from ordinary public chain observers. Deposits, exits, fees, tags, timing and interactions with RPC or relay providers can still reveal information. The order service records merchant assertions. Independent settlement verification takes place on the merchant client.

## Offline checks

Run `node --test tests/private-service.mjs tests/sdk-reconciliation.mjs` to exercise SQLite state transitions, concurrent reservations, recovery, quote replacement and SDK note matching. Run `node tests/private-flow.mjs` with Chromium installed for the browser journey. These tests use simulated chain data and synthetic identities. They do not broadcast a transaction or establish live settlement.
