# PACTORA — initial product scope

## Product thesis

A single workspace should connect the records an organization creates to the work it performs and the commitments it must fulfill. PACTORA should reduce re-entry, lost evidence and disconnected follow-up across documents, customers, invoices and agreements.

## Primary users

- Small and medium businesses
- Independent professionals and service providers
- Operations and administration teams
- Organizations that exchange documents and approvals
- Individuals managing important personal documents

## Platform domains

| Domain | Core capability | Initial priority |
| --- | --- | --- |
| Identity & workspace | Accounts, organizations, memberships, roles | P0 |
| Documents | Metadata, private files, immutable versions, templates | P0 |
| Commercial | Customers, quotes, invoices, payment records | P1 |
| Treasury | Cash/bank/Mobile Money accounts, attributed movements, transfers and reconciliation | P1 |
| Agreements | Contracts, obligations, deadlines, evidence | P1 |
| Signatures | Signer journeys, consent, evidence, provider adapters | P2 |
| Automation | Rules, events, reminders, webhooks | P2 |
| AI assistance | Extraction, classification, drafting with human review | P2 |
| Verification | Document provenance and authorized checks | P3 |
| Personal space | Private documents and expiry reminders | P3 |

## Non-goals for the first release

- Claiming that a drawn signature is automatically legally qualified.
- Claiming that a visual stamp is an official institutional seal.
- Acting as a bank, payment institution, certificate authority or government registry.
- Publishing sensitive documents or personal information by default.
- Building every domain before validating the document and workspace foundation.

## Release gate

A capability is not production-ready until its authorization rules, failure states, audit events, data lifecycle, tests and operational requirements are documented and verified.
