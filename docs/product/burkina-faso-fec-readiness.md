# Burkina Faso — readiness plan for FEC / SECeF

Status: product and integration requirements only. This document does **not** certify PACTORA, provide tax advice, or establish that a generated PDF is a legally certified invoice.

Research checked: 27 December 2026.

## Official context to track

- The DGI announced the launch of the Facture électronique certifiée (FEC) on 6 January 2026, describing it as the successor to the 2017 standardized-invoice regime.
- A DGI communication published in October 2026 states that use of a Système électronique certifié de facturation (SECeF) will be required from 1 January 2027 for taxpayers under the Direction des grandes entreprises (DGE). The communication describes a staged rollout and refers to an approved Unit of Invoicing (UF), Module de Contrôle de Facturation (MCF), or homologation of an eligible in-house solution.
- The DGI's published CGI text for articles 562–564 describes invoice content and standardized-invoice rules. The DGI's FEC/SECeF publications and current applicable texts must be rechecked before implementing or activating any fiscal workflow.

Official references:
- DGI, 6 January 2026: https://dgi.bf/modernisation-du-systeme-de-facturation-au-burkina-faso-une-nouvelle-ere-souvre-avec-la-fec-au-service-des-entreprises-et-de-la-transparence-economique/
- DGI, October 2026 communication on SECeF for DGE: https://dgi.bf/wp-content/uploads/2026/10/COMMUNIQUE-DIRECTRICE-GENERALE-DES-IMPOTS-UTILISATION-OBLIGATOIRE-DES-SECEF-PAR-LES-GRANDES-ENTREPRISES-1.pdf
- DGI, CGI verification: https://dgi.bf/verification/CGI

## Non-negotiable product boundary

A PACTORA-generated PDF, a QR code, an internal sequential number, or a thermal printout is not by itself a FEC/SECeF-certified invoice. The UI and API must never label a document "certifié", "conforme DGI", or "FEC" unless the organization is connected to an officially accepted/homologated process and the certification result is verified.

## Data model and integration requirements

1. Keep the existing PACTORA sales document and payment ledgers authoritative for commercial operations.
2. Add a separate fiscal profile per organization only after confirming required official fields and their validation rules. Candidate fields to verify include IFU, legal identity, address, tax regime, DGE/DME classification, and certification equipment/provider reference.
3. Model fiscal issuance as a separate state machine from commercial document status. A commercial invoice may be drafted/issued internally without implying fiscal certification.
4. Persist the certification transaction reference, device/provider identity, issued-at timestamp, response digest, and an immutable response/evidence record only when supplied by the authorized SECeF/UF/MCF integration.
5. Make certification idempotent. Retries must not create duplicate fiscal issuance; use an idempotency key and reconcile uncertain responses before retrying.
6. Do not generate, invent, or locally sign a fiscal authorization number, sticker, QR payload, or certification stamp.
7. Preserve correction, cancellation, credit-note and refund trails as separate append-only events; do not rewrite a certified original invoice.
8. Keep credentials and device secrets outside client code. Enforce tenant scoping and least-privilege server-side access.
9. Provide an explicit "not connected / not certified" state until a supported official integration is configured and verified.
10. Store the source of every jurisdictional rule and the date last reviewed; require legal/accounting review before production activation.

## Delivery phases

- [ ] Confirm each organization's tax regime and whether it falls within the current DGE/DME rollout.
- [ ] Obtain the official technical specification and homologation path for the relevant SECeF / UF / MCF.
- [ ] Decide whether PACTORA integrates with an approved external device/provider or pursues its own homologation.
- [ ] Implement a server-only adapter with request signing/authentication exactly as specified by the authority/provider.
- [ ] Add sandbox contract tests, idempotency/retry tests, timeout reconciliation, tenant isolation and immutable evidence tests.
- [ ] Add UI statuses that clearly distinguish commercial PDF, submitted, certified, rejected, and certification unknown.
- [ ] Complete legal/accounting review and obtain the required approval/homologation before claiming compliance.

## Current PACTORA position

PACTORA has commercial document numbering, invoice/quote workflows, credit notes, refunds, PDF generation, secure receipt sharing and thermal output tooling. Those capabilities are useful foundations but do not establish FEC/SECeF certification. No official SECeF adapter or homologation is claimed by this document.
