# Marketplace commerce foundation

## Product boundary

A listing price, a payment attempt, an entitlement, and a creator payout are separate records. Installing a paid .pact must never be authorized by a browser redirect or a client-provided success flag. Only a verified provider notification or server-side provider status lookup can settle an order and grant an entitlement.

## Settlement arithmetic

src/lib/marketplace/commerce.ts is the provider-neutral arithmetic kernel. It uses integer minor units and BigInt intermediates; commission is supplied by policy rather than hard-coded. It separately reports buyer charge, creator receivable and platform net after processor fees. The processor fee payer is explicit (platform, creator or buyer). XOF/XAF are zero-decimal currencies; EUR/USD use cents.

This module does not choose a commission rate, payment fee policy, tax treatment, refund policy or payout schedule. Those require an approved commercial policy and provider contract.

## Provider assessment (official documentation checked 20 December 2026)

### CinetPay — leading first integration candidate

- Official API Direct describes one API account for collections and transfers, including Burkina Faso, with Orange Money, Moov Money, Wave and bank cards; it documents signed webhooks and sandbox/production environments.
- API Direct: https://cinetpay.com/products/api-direct
- Collection overview: https://cinetpay.com/products/payments

### PayDunya — relevant alternative / secondary rail

- Official SoftPay documentation lists Burkina Faso Orange Money and Moov Burkina Faso methods.
- Official API PUSH documentation describes withdrawals/disbursements to customer wallets.
- Documentation: https://developers.paydunya.com/doc/FR/softpay and https://developers.paydunya.com/doc/FR/api_deboursement

## Integration gates before real money

1. Verify a merchant account and contract for the legal entity operating Pactora.
2. Obtain sandbox credentials and confirm exact country account, supported rails, fees, limits, chargebacks and payout destinations.
3. Implement provider adapters server-side; never expose secrets to the browser.
4. Persist immutable payment attempts and idempotency keys before checkout.
5. Verify webhook signatures, then query provider status server-to-server before marking paid.
6. Maintain a double-entry settlement ledger; refunds and reversals are compensating entries, never destructive edits.
7. Hold creator proceeds until provider settlement and the applicable dispute window; record payout requests and provider references.
8. Enable paid .pact installation only after an entitlement is granted from a verified paid order.

No provider is connected and no live money movement is enabled by this foundation.