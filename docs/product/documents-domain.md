# Documents domain — initial contract

## Purpose

The Documents module is the first operational domain built on top of PACTORA workspaces. It stores document metadata separately from private binary objects and preserves every uploaded revision as an immutable version.

## Data model

- `documents`: organization-scoped record, title, type, status, creator and timestamps.
- `document_versions`: immutable version number, private storage path, original filename, declared MIME type, byte size, mandatory SHA-256 digest for new versions, creator and timestamp.
- `audit_logs`: security and business events are appended by trusted server operations. Client users cannot write audit rows directly.

A document is never made public by this model. Public sharing, external signing and expiring download links require separate, explicitly authorized workflows and must not be inferred from a document's existence.

## Commercial document numbering

Commercial documents use organization-scoped counters separated by document type and issue year. The database allocates numbers in a BEFORE INSERT trigger using an atomic upsert against sales_document_sequences. Current prefixes are DEV (quote), FAC (invoice), PRO (pro forma), AVO (credit note), BC (purchase order) and BL (delivery note). The displayed number follows PREFIX-YYYY-00001 and is generated when the document is saved.

The counter table has RLS enabled and no direct authenticated grants or policies. A failed document transaction rolls back its number allocation. CI covers rollback and two-session concurrent number allocation. The sequence is monotonic per organization/type/year; voided or deleted historical numbers are not recycled.

## Quote acceptance and invoice conversion

An emitted quote can be marked accepted by an active organization manager after the business has received the customer's acceptance through its chosen channel. This internal status update is an operational record, not a customer signature or proof of a qualified electronic signature. An accepted quote can be converted once into a draft invoice. The conversion copies its contact, line descriptions, quantities, unit prices, tax rates and notes, allocates a new invoice number, and stores a tenant-scoped source-document link. The source quote and invoice remain separate records; the source quote cannot be converted twice or have its status changed after conversion. The invoice remains a draft until a manager explicitly issues it.

## Private object key

The private bucket is `pactora-private-documents`. Object keys follow:

```text
<organization_uuid>/<document_uuid>/<version_uuid>/<sanitized-filename>
```

The first two path segments bind an upload to an existing document and tenant. The version row is registered only after the object exists. A download is permitted only after that version row exists and the requester is still an active member of the organization.

## Upload lifecycle

1. Authenticate the user and resolve the active organization membership on the server.
2. Create a document metadata row; never accept an organization ID as proof of authorization.
3. Generate a version UUID and upload to the private bucket using the tenant/document/version key.
4. Validate file size, MIME allowlist, filename and a basic file signature check on the server. Malware scanning and full archive/content inspection remain outstanding.
5. Insert the immutable version row only after the Storage upload succeeds.
6. Serve downloads through an authenticated route that issues a 60-second signed URL after checking organization membership and the registered version.
7. On failure after upload, attempt to archive the incomplete document; archival may fail and privileged cleanup/reconciliation is still required. Do not grant client-wide delete access.

## Authorization rules

- Active organization members can read documents and registered versions in that organization.
- Active owners, admins, managers and members can create documents and add versions to active documents; viewers are read-only.
- The document creator, an organization owner/admin, or an active manager can update document metadata and archive it.
- Archived documents are not returned by the normal active-document query and their object download policy is disabled.
- Version rows and storage objects are not mutable/deletable by ordinary client roles.
- Cross-organization reads, writes and storage access must fail even if a caller knows a UUID or object key.

## Initial file limits

The private bucket enforces a 50 MiB maximum and a MIME allowlist for PDF, common images, Office Open XML documents and plain text. These are baseline controls, not a substitute for malware scanning, content sniffing, archive-bomb protection or server-side validation.

## Release gates

Before production:
- Apply the migrations to an isolated Supabase project and run PostgreSQL integration tests.
- Test cross-tenant access, suspended memberships, archived documents, forged paths, unregistered uploads, version tampering and MIME/size boundaries.
- Verify that storage policies work with the exact Supabase Storage version and SQL role grants.
- Implement server-side audit events, upload orchestration, signed download handling and cleanup reconciliation.
- Add malware scanning and operational alerting before accepting untrusted files at scale.

The branch includes a user-facing private upload vault, authenticated signed-download route, commercial document numbering, and PostgreSQL migration/security integration tests. The upload action archives incomplete records on failure, but orphan cleanup, malware scanning, live Supabase staging validation and production deployment are still required.


## Credit notes and cash refunds

A credit note is a commercial adjustment linked to one issued invoice through `credited_invoice_id`. It is not a negative payment and does not rewrite the original invoice or payment history. Credit notes use the AVO numbering prefix and are created as drafts by a manager. The database serializes creation on the source invoice and reserves the amount of all non-void credit notes (including drafts), preventing aggregate credits from exceeding the original invoice total. Tenant and currency are validated together. The generic document-creation RPC cannot create an unlinked credit note.

A refund is a separate append-only `sales_refunds` cash-out ledger. It is manager-only, locks the source invoice, and cannot cumulatively exceed cash payments actually received. A refund may optionally be allocated to an issued credit note; allocations against that note cannot exceed its issued amount. Issued credit notes are immutable and cannot be voided; draft credit notes may be voided to release their reservation. Refunds do not delete, mutate or reverse payment rows. Credit-note creation and refund recording both generate audit events.

Current scope: credit-note creation and refund recording are database workflows with tenant-scoped foreign keys, RLS and PostgreSQL integration assertions. The workspace UI supports preparing and issuing credit notes, recording refunds, and reviewing payment/refund journals, issued and reserved credits, net cash received, refundable cash and net receivable. Payment-provider reversals and automated provider reconciliation remain unimplemented. Tax/accounting treatment must be configured for the applicable jurisdiction before production use.


### Net receivable after credits and refunds

The payment-validation trigger now computes the collectible balance as the invoice total minus issued (sent) credit notes and net cash received (payments minus recorded refunds). It locks the invoice row before validating a new payment, serializing payment attempts with refunds and credit-note creation. A draft credit note reserves available credit capacity but does not reduce the receivable until it is issued. The document detail view displays issued and reserved credits separately, net cash received, net receivable, cash refund history and eligible credit-note allocations. PostgreSQL integration coverage verifies that a payment exceeding the reduced net receivable is rejected.


### Invoice status reconciliation

Invoice workflow status is reconciled from the net commercial receivable and net cash ledger: issued credit notes reduce the receivable, while refunds reduce net cash received. A fully settled invoice is marked `paid`; a positive but insufficient net cash balance is `partially_paid`; a fully refunded balance reopens to `sent` (or `overdue` when its due date has passed). The database runs this reconciliation after payment posting, refund insertion and credit-note issuance. Only nested database-triggered reconciliation may reopen a settled invoice; direct backward status changes remain rejected. PostgreSQL integration assertions cover settlement after credits, refund-driven reopening and subsequent re-settlement.


## File integrity fingerprints

Every new upload is hashed server-side with SHA-256 over the exact bytes read from the submitted file. The lowercase 64-character digest is stored with the immutable version row and displayed in the document version history. PostgreSQL rejects new version rows without a well-formed digest and rejects every update or deletion of a registered version. Historical versions created before this control may retain a NULL digest; the system does not fabricate fingerprints for files it can no longer independently verify. The digest detects byte-level changes when compared with a freshly computed hash, but it is not a digital signature, timestamp authority or proof of who authored the file.

### Téléchargement et échecs du coffre organisationnel

La route de téléchargement exige une session, un document actif et une version de la même organisation ; les politiques RLS restent la source d'autorité, y compris pour Storage. Elle émet une redirection non mise en cache vers une URL signée de 60 secondes et une politique de référent restrictive. Une URL déjà délivrée est un jeton au porteur : elle peut rester utilisable jusqu'à son expiration même après révocation d'accès ou archivage. Ces en-têtes concernent la réponse PACTORA, pas ceux de l'objet servi par Storage ; la configuration de cache du service de stockage doit être vérifiée séparément en production.

Le téléversement vérifie le rôle actif avant de lire le contenu ; RLS vérifie de nouveau chaque opération. Les opérations document, objet et version ne forment pas une transaction distribuée. En cas d'échec, l'archivage est tenté mais peut lui-même échouer, ou un objet privé orphelin subsister : le message ne prétend pas que le nettoyage a réussi. Une réconciliation administrative et des essais sur une instance Supabase réelle restent nécessaires.


### Édition de la fiche

La fiche du coffre organisationnel permet de modifier le titre, le type et une description facultative (2 000 caractères maximum). Un membre actif peut modifier sa propre fiche ; owner, admin et manager peuvent modifier les fiches de leur organisation. Les viewers et les autres membres sont en lecture seule. Le serveur vérifie la session et cible uniquement un document actif de l'organisation demandée ; la politique RLS existante reste l'autorité au moment de l'écriture. Le trigger existant journalise `document.updated`, incluant notamment le titre et le type mais pas la description : le titre peut donc figurer dans le journal consultable par les administrateurs. L'édition ne modifie ni fichier, ni version, ni empreinte.

Les tests unitaires couvrent la validation, les erreurs et les requêtes bornées ; les assertions PostgreSQL couvrent les rôles et l'audit dans une transaction annulée. Les tests locaux sans PostgreSQL ne remplacent pas leur exécution réelle en CI ou sur une instance isolée.
