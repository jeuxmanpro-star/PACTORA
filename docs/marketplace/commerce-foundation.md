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

The schema and settlement functions exist in Pactora Dev, but no CinetPay or PayDunya adapter/webhook is currently present in the application repository. A browser redirect or client-side success flag must never call the confirmation function. The provider adapter must verify the webhook signature and confirm the transaction server-to-server before settlement.

## Currency and pricing

XOF/XAF use whole FCFA amounts. EUR/USD use minor units (cents). Commission policy must be deliberately configured; do not hard-code a platform rate. The checkout flow must preserve the offer version and price snapshot on each order.

## Operational status

- Existing commerce schema verified in Supabase project `pactora-dev`.
- This workstream must reuse the existing schema and database functions.
- Paid checkout and creator payouts are not live until a provider adapter and verified webhook are implemented and tested.
- Do not apply the abandoned duplicate schema proposal to Dev or Production.
