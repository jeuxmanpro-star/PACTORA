# Commercial domain

## Scope
The commercial core provides organization-scoped customer/supplier records, quote and invoice headers, line items, and append-only payment entries. It is a ledger-oriented foundation, not yet an accounting or tax-compliance engine.

## Money representation
All monetary values are integer minor units with an ISO 4217 currency code. For XOF, one unit is one FCFA; do not apply a two-decimal assumption. Quantity and tax rate use PostgreSQL numeric types, never binary floating-point in persistence.

## Authorization
- Active organization members can read commercial records.
- Active members can create contacts and sales documents, with created_by = auth.uid().
- Owner/admin/manager can update contacts, documents and line items.
- Payments can be recorded by active members but are append-only from the authenticated API.
- Cross-organization references are rejected by composite foreign keys.
- Client-side deletion is not granted; archive/void workflows preserve history.

## Invariants and release gates
- Document numbers are unique per organization.
- Line subtotal, tax and total are derived by a PostgreSQL trigger using decimal numeric arithmetic and per-line half-up rounding; clients cannot write those monetary columns.
- Header subtotal, tax and total are recomputed from persisted lines in a SECURITY DEFINER trigger; direct client insert/update privileges exclude all aggregate amount columns.
- Line mutations are limited to draft documents. The application must still validate tax policy, rounding jurisdiction, payment settlement and audit events before production.
- A payment is a record of an event, not a mutable balance. Outstanding balance is derived from posted payments and must be reconciled by a trusted transaction.
- This migration has not been applied to a live database. PostgreSQL integration, RLS role-matrix tests, transaction-safe numbering, tax rounding, audit event writes and legal review remain release gates.


## Présentation documentaire et graphiques

Les documents commerciaux existants (devis, factures, pro forma, avoirs, bons de commande et bons de livraison) disposent d'un studio de présentation côté interface. Quatre thèmes sont disponibles : classique, éditorial, minimal et registre. Le thème agit uniquement sur le rendu et l'impression PDF du navigateur ; il ne modifie ni les données, ni les montants calculés en base, ni le statut, ni l'historique. Les coordonnées du destinataire proviennent du contact lié au document et sont lues dans le périmètre de l'organisation.

Le tableau de bord propose quatre géométries de visualisation (courbe lissée, aire, barres et paliers) ainsi que trois traitements visuels (signature de marque, monochrome et chaleureux). La géométrie SVG est construite par une fonction pure testée, avec contrôles des dimensions et des valeurs. Les données affichées restent celles de l'activité commerciale réelle.

Limites de cette version : les modèles ne sont pas encore sauvegardés par organisation ou par utilisateur ; l'édition libre de blocs, le logo/tampon dynamique, les mentions fiscales paramétrables, les numéros de page, les formats d'export serveur et les reçus de paiement autonomes ne sont pas couverts par ce studio. L'impression utilise la fonction PDF du navigateur, et ne constitue pas une signature électronique ni un archivage probant.

## PDF download
- `GET /api/organizations/{organizationId}/documents/{documentId}/pdf` returns the quote, invoice or credit note as a server-generated PDF attachment. The detail page links to it for every member who can read the document.
- The route requires an authenticated session and reads the document, its lines, the issuer and the customer through RLS, each query also filtered by the organization of the URL. A document of another organization answers 404. Responses are never cached.
- The PDF repeats the stored amounts (subtotal, taxes, total, line totals); nothing is recomputed. Payments, refunds and remaining balance are not printed.
- A draft carries a "BROUILLON" watermark and a void document "ANNULÉ", so neither can pass for an issued document. Long documents paginate with a repeated table header and `Page x / n`.
- Standard PDF fonts are used: characters outside Windows-1252 (emoji, non-Latin scripts) are printed as `?`. No logo, tax identifier or legal footer is printed yet because the organization settings do not store them.
- The file is generated on demand and is not stored or versioned; e-mail delivery to the customer is not implemented.
