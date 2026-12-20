# Marketplace commerce foundation

PACTORA Dev already contains the provider-neutral commerce schema. Do not create a second order, entitlement or ledger model.

## Existing Dev model

- `marketplace_pact_offers`: versioned free/paid offers with XOF, XAF, EUR and USD pricing.
- `marketplace_commerce_policy`: configurable platform commission in basis points.
- `marketplace_pact_orders`: buyer, creator, package version, gross amount, commission snapshot, creator receivable, idempotency key and expiry.
- `marketplace_pact_payment_attempts`: provider-specific attempt state and checkout URL.
- `marketplace_provider_events`: deduplicated provider event identifiers and payload hashes.
- `marketplace_pact_entitlements`: rights granted after confirmed payment.
- `marketplace_creator_ledger_entries`: creator sale, refund, payout and adjustment movements.

## Existing database functions

- `publish_marketplace_pact_package_with_offer(...)`
- `set_marketplace_pact_offer(...)`
- `create_marketplace_pact_order(...)`
- `register_marketplace_pact_payment_attempt(...)`
- `confirm_marketplace_pact_payment(...)`

The confirmation function grants the entitlement and credits the creator ledger only after the trusted provider-confirmation path is invoked.

## Payment boundary

The provider-neutral schema, CinetPay checkout adapter and webhook are present in the application repository. A browser redirect or client-side success flag must never call the confirmation function. The webhook validates the stored CinetPay notify token, then confirms the merchant reference, transaction reference and canonical provider status server-to-server before settlement.

## Currency and pricing

XOF/XAF use whole FCFA amounts. EUR/USD use minor units (cents). Commission policy must be deliberately configured; do not hard-code a platform rate. The checkout flow must preserve the offer version and price snapshot on each order.

## Operational status

- Existing commerce schema verified in Supabase project `pactora-dev`.
- This workstream must reuse the existing schema and database functions.
- Paid checkout and creator payouts are not live until a provider adapter and verified webhook are implemented and tested.
- Do not apply the abandoned duplicate schema proposal to Dev or Production.


## Implemented application layer

The Marketplace now has native records for:
- immutable versioned commercial offers (free or paid);
- order snapshots bound to the exact offer version and commission policy;
- idempotent CinetPay payment attempts with merchant transaction IDs;
- organization-scoped purchase entitlements;
- an append-only creator receivable ledger;
- provider event deduplication and server-only settlement RPCs.

The checkout route creates an order and payment attempt, then initializes CinetPay server-to-server. The browser receives only the provider's validated HTTPS checkout URL. A return URL is informational only: access is granted only by the webhook handler after checking the stored notify token, matching the merchant and transaction references, and performing a fresh server-to-server status lookup. The immutable order and attempt snapshots are checked against any amount/currency fields returned by CinetPay; the webhook body itself is never trusted as proof of payment.

The provider integration uses the current CinetPay API Direct flow:
- OAuth token: POST /v1/oauth/login
- Payment initialization: POST /v1/payment
- Canonical verification: GET /v1/payment/{merchant_transaction_id}
- Sandbox host: https://api.cinetpay.net
- Production host: https://api.cinetpay.co

Official references:
- https://cinetpay.com/products/api-direct
- https://github.com/cinetpay/cinetpay-js
- https://github.com/cinetpay/cinetpay-seamless

### Server configuration

Configure these only in the server environment (never NEXT_PUBLIC variables):
- `CINETPAY_API_KEY_BF`
- `CINETPAY_API_PASSWORD_BF`
- `APP_URL` (canonical HTTPS origin of Pactora)

A `sk_test_` key selects the CinetPay sandbox host; live credentials select production. `CINETPAY_BASE_URL`, if explicitly set, is restricted to the two official API hosts. The country defaults to BF and can be set with `CINETPAY_COUNTRY`.

The platform commission is intentionally not preconfigured. A platform administrator must approve and set it through the protected `set_marketplace_commerce_policy` RPC before orders can be created. This prevents silently choosing a business rate.

### Current limitations and activation gates

- CinetPay checkout is currently enabled in code for Burkina Faso XOF only; XAF/EUR/USD offers can be published but cannot yet be paid through this first rail.
- The merchant account, KYC, sandbox credentials, payment channel activation and actual callback delivery must be verified by the Pactora operator.
- No real payment has been executed in this development session; merchant credentials, KYC and callback delivery still need a sandbox validation.
- Creator sale credits are recorded after verified payment. Creators can submit payout requests; the balance is reserved until an administrator approves, rejects or confirms the transfer. A platform-admin queue records the provider and transfer reference, and only a confirmed payout writes the ledger debit.
- Automated CinetPay transfers, refunds, chargebacks and tax documents remain follow-up work. Payout requests currently use a manual review/transfer-reference workflow and do not collect or store payout destination details.
- Never grant access from the browser return, a client callback, or a raw webhook status.


## Creator payout requests

Creator proceeds are recorded only after a verified successful provider status. A creator with a public creator profile can request a payout from the XOF balance. The request reserves the requested amount immediately, preventing multiple pending requests from spending the same balance.

The platform-admin payout queue supports approval, processing, rejection and completion. A payout is marked paid only when an operator supplies a confirmed transfer reference; this writes a compensating negative entry to the creator ledger. Payout destination details are deliberately not collected in the public creator profile or the request form. The current flow is a controlled/manual settlement process, not an automated transfer API.

The CinetPay transfer API and PayDunya disbursement API remain separate integration work. Before automating transfers, complete merchant KYC, verify recipient ownership, implement beneficiary validation, idempotent transfer attempts, signed/canonical provider verification and reconciliation.
