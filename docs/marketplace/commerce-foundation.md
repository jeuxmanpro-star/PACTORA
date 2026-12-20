# Marketplace commerce foundation

The marketplace is provider-neutral. A listing price, a payment attempt, a verified settlement, an entitlement and a creator payout are distinct records.

## Current implementation

- Native settlement arithmetic: `src/lib/marketplace/commerce.ts` uses integer minor units and BigInt intermediates.
- Pricing and currency metadata on .pact listings: free by default; FCFA currencies use zero decimal places.
- Orders snapshot the package version, buyer, creator, gross amount, commission policy, processor fee payer and calculated split.
- Payment attempts and provider webhook event IDs are idempotency-protected.
- Entitlements are separate from payment success redirects.
- Ledger transactions and entries use a deferred double-entry balance constraint.
- Paid .pact installation is rejected unless a server-granted entitlement exists.

## Security boundary

The browser cannot mark an order paid or grant an entitlement. A future CinetPay or PayDunya adapter must verify the webhook signature and confirm status server-to-server before changing an order, granting an entitlement or posting ledger entries. Provider credentials stay server-side. Refunds and reversals must be compensating ledger transactions, not edits to historic entries.

## Not enabled yet

No payment provider is connected, no live collection or creator payout is active, and the current public catalog remains free. The schema is a foundation, not a claim that real money is moving.

## Operational gate

Apply the additive migration `20261220201000_marketplace_commerce_foundation.sql` to Pactora Dev before deploying code that reads the new columns or entitlement table. Do not apply it to production until the payment policy, provider contract and rollout are approved.
