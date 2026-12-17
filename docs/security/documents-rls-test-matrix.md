# Documents module — authorization test matrix

Run these checks against an isolated Supabase/PostgreSQL environment with the Storage schema and realistic authenticated JWT claims. Do not treat mocked unit tests as proof of RLS behavior.

| Scenario | Expected result |
| --- | --- |
| Active member reads a document in own organization | Allow |
| Active member reads a registered version in own organization | Allow |
| User from another organization reads by known document UUID | Deny |
| User from another organization reads by known storage object key | Deny |
| Suspended member reads document or storage object | Deny |
| Member uploads beneath an existing document in own organization | Allow |
| Member uploads beneath a document in another organization | Deny |
| Member uploads beneath a nonexistent document | Deny |
| Version row references an object that does not exist | Deny at trusted upload orchestration boundary |
| Version row points to a different tenant/document path | Deny |
| Client updates or deletes a version row | Deny |
| Client deletes or replaces a stored object | Deny |
| Creator or manager archives a document | Allow |
| Ordinary member archives another user's document | Deny |
| Archived document object is downloaded | Deny |
| Unregistered uploaded object is downloaded | Deny |
| Anonymous user reads any private document object | Deny |

## Required test setup

- At least two organizations with users A and B and a third suspended membership.
- Set JWT subject/role claims as Supabase does in production.
- Exercise SQL table policies and Storage API policies separately.
- Assert both positive and negative outcomes; a successful insert alone does not prove tenant isolation.
- Record the database/storage version and migration revision used by the test run.


## Stamp Studio — batch multi-pages

- Le serveur borne chaque lot à 30 placements et valide les coordonnées, dimensions, pages et rotations avant tout rendu.
- Les références de cachets sont relues côté serveur avec le filtre d'organisation et l'exclusion des actifs archivés ; aucun chemin Storage fourni par le client n'est accepté.
- Le moteur vérifie l'empreinte SHA-256 du PDF source, charge les octets des PNG privés et crée une nouvelle version sans écraser la source.
- Les tests unitaires couvrent plusieurs cachets sur plusieurs pages, rotations, pages inexistantes, rotations invalides, lots vides/surdimensionnés et empreinte source.


## Stamp Studio — preuve d'apposition

| Surface | Acteur | Contrôle attendu |
| --- | --- | --- |
| Enregistrement d'un cachet | Gestionnaire | Signature binaire conforme au MIME, checksum SHA-256 et stockage privé |
| Apposition sur PDF | Gestionnaire | Cachet actif du même tenant, PNG réel valide, checksum re-vérifié |
| Enregistrement de version | Gestionnaire | RPC transactionnel, document verrouillé, source toujours dernière version |
| Historique d'apposition | Membre actif du tenant | Lecture RLS limitée au document et à l'organisation |
| Modification/suppression de preuve | Tout acteur, y compris SQL privilégié | Refus par trigger immuable |
| Apposition concurrente sur même source | Deux gestionnaires | Un seul enregistrement peut consommer la version source ; l'autre doit recharger |
| Référence de cachet archivé ou autre tenant | Gestionnaire | Refus atomique par RPC et verrouillage des lignes de cachet |

## Stamp application evidence verification

- Only active organization managers can invoke the server-side verification action.
- The action scopes the evidence record and both immutable PDF versions to the same organization and document.
- Source and output objects are downloaded from private Storage on the server; no signed download URL or file bytes are returned to the browser.
- SHA-256 is recomputed from the stored bytes and compared with both the immutable evidence snapshot and the corresponding version records.
- Placement count, identifiers, digest format, page bounds, normalized geometry and rotation are validated before a positive result is returned.
- Missing private objects stop the check without changing document state; mismatches are reported as anomalies, never silently repaired.


## Unified document evidence timeline

- Timeline reads require an authenticated owner, admin or manager through `can_manage_org`.
- The RPC verifies that the document belongs to the requested organization before projecting events.
- Results are bounded to 1–200 rows and are read-only projections of document versions, immutable stamp applications, contract evidence, sales-document file links and audit events.
- Directly represented version, stamp and commercial-link events are excluded from the generic audit projection to prevent duplicate timeline entries.
- No private storage path, signed URL, or file bytes are returned by the timeline RPC.
- Non-manager organization members do not receive the timeline UI and cannot invoke the RPC.
