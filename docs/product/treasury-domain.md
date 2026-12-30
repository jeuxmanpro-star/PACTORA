# Treasury domain — cash accounts and attributed movements

## Purpose

The treasury domain answers a different question from the commercial and expense registers: where did cash actually move, and which cash or bank account did it affect?

PACTORA does not create a second generic cash ledger. It attributes existing immutable financial events to named organization accounts and derives balances from those source records.

## Account model

An organization can create separate accounts for:
- physical cash desks;
- bank accounts;
- Mobile Money wallets;
- card-clearing accounts;
- other explicitly named cash-equivalent accounts.

Every account has one ISO 4217 currency, an explicit opening balance and an opening-balance date. Opening balances are signed integer minor units. Account identity and opening balance are immutable after creation. An account can be archived but never deleted or reactivated; archived accounts remain visible in historical reporting and cannot receive new movements.

## Source-of-truth ledgers

Account attribution is optional on historical and existing ledger rows:
- `sales_payments.account_id`: incoming customer cash;
- `sales_refunds.account_id`: cash refunded to customers;
- `expense_payments.account_id`: cash paid to suppliers or for expenses.

A null account means the financial event is recorded but has not been attributed to a cash account. Such rows are excluded from per-account balances until reconciled. Authorized managers can now create an immutable row in `cash_movement_attributions`; the source ledger row is never updated.

The source payment/refund/expense-payment records remain the source of truth. `cash_movement_attributions` stores only the historical account assignment (source type, source ID, account, currency, date and actor), not a duplicate amount or financial event. The balance and activity views join the original source row to that assignment, so attribution cannot create a second receipt or expense.

## Internal transfers

`cash_transfers` is a separate append-only ledger because moving funds between two accounts is not a customer receipt or supplier expense. Each transfer is one atomic record with source account, destination account, amount, currency and date. Both accounts must be active, belong to the same organization, share the same currency and have an opening date no later than the transfer date.

The transfer RPC locks both account rows in deterministic UUID order to prevent reciprocal-transfer deadlocks. The transfer decreases the source balance and increases the destination balance by the same amount. The RPC checks the source account's derived available balance as of the transfer date while holding both account locks, so an internal transfer cannot create an overdraft or consume a future-dated receipt. It has no effect on the organization's aggregate cash position.

## Balance calculation

For each account:

`balance = opening balance + attributed receipts - attributed refunds - attributed expense payments - outgoing transfers + incoming transfers`

The account balance view is an **as-of-today** position: only movements dated on or before the database's current date contribute to the displayed balance. Future-dated receipts remain visible in the movement journal with their value date, but do not increase cash currently available. Outflow and transfer guards independently evaluate availability as of the movement/transfer date.

All calculations use exact integer/numeric arithmetic. Currency is never mixed. Balances are derived at query time and are not stored as mutable account totals.

## Authorization and audit

- Only active organization managers (owner, admin or manager) can create/archive accounts, attribute movements, transfer funds or view treasury accounts and balances.
- Account and transfer tables have RLS enabled and no direct client write grants.
- Creation, archive, transfer and historical attribution operations are audited.
- Historical attribution is manager-only, organization/currency/date checked, unique per source movement and append-only; source rows are not modified.
- Account identity/opening balance and transfer records are immutable.
- Composite foreign keys enforce organization and currency consistency.
- Existing unattributed rows remain valid and are not automatically assigned.

## Current implementation boundary

The treasury migrations add account creation, archiving, immutable internal transfers, optional account attribution on the three existing financial ledgers, an account-aware expense-payment RPC, immutable historical movement attribution and manager-only derived balance/activity views.

The current workspace interface now supports account creation and archival, opening-balance capture, account balance and activity views, historical movement attribution, and internal transfer entry. These workflows are server-authorized and backed by immutable database records. Browser-level end-to-end validation and responsive-device QA remain outstanding.

This is the treasury foundation, not yet a full bank reconciliation product. The following remain separate work:
- bank statement import and transaction matching against the reconciled source movements;
- reconciliation sessions, statement balances and controlled adjustments;
- cash-flow forecasting, which must distinguish forecasts from posted movements;
- provider synchronization for banks and Mobile Money;
- end-to-end browser testing of the complete historical attribution workflow and its mobile presentation.

PACTORA must never infer a bank balance from invoices, expense commitments or payment methods. Only posted, attributed movements and an explicit opening balance contribute to an account balance.


## Relevés bancaires et rapprochement

Le rapprochement bancaire est un registre séparé du journal de trésorerie. Une session conserve le compte, la période, le solde d'ouverture et le solde de clôture déclarés sur le relevé. Les lignes importées ou saisies restent des preuves du relevé ; elles ne créent jamais de mouvement de trésorerie.

Chaque ligne doit être rapprochée d'un mouvement Pactora existant sur le même compte, à la même date, dans la même devise, avec le même montant signé et le même sens. Un mouvement source ne peut être utilisé qu'une fois pour un compte donné. Les transferts internes sont distingués par compte et par sens. Une ligne non rapprochée empêche la clôture.

La clôture vérifie successivement que toutes les lignes sont rapprochées, que le solde d'ouverture augmenté des lignes du relevé égale le solde de clôture déclaré, puis que ce solde correspond au solde du grand livre de trésorerie à la date de fin. Toute différence bloque la clôture : aucune écriture d'ajustement automatique n'est créée et aucun mouvement historique n'est modifié.

Les sessions sont limitées à l'organisation et aux responsables financiers. L'ouverture, le rapprochement d'une ligne et la clôture sont audités. L'interface permet d'ouvrir une période, de saisir les lignes du relevé, de sélectionner les mouvements compatibles et de demander une clôture contrôlée. Les périodes antérieures à la date d'ouverture du compte sont refusées. L'import accepte CSV, OFX/QFX, SWIFT MT940 et ISO 20022 CAMT.053, avec un fichier de 2 Mo maximum et 2 000 lignes maximum. Le CSV détecte le séparateur (virgule, point-virgule ou tabulation) et les colonnes usuelles ; les formats structurés sont détectés à partir de leur contenu et non de leur seule extension. Les dates, montants, sens, références et devises sont prévisualisés et validés. L'enregistrement est atomique : une ligne invalide ou un doublon annule tout le lot. L'import PDF accepte les fichiers de 30 Mo maximum et 20 pages maximum. Les pages contenant du texte sont extraites avec PDF.js ; les pages scannées sont reconnues localement dans le navigateur par OCR français/anglais. L'analyse PDF ne transmet pas le document au serveur. Le parseur n'accepte que les lignes datées dont le sens et les montants sont explicitement déterminables ; les colonnes débit/crédit ambiguës bloquent l'import et doivent être vérifiées ou converties en CSV/OFX/MT940/CAMT.053. Les lignes PDF restent une preuve de relevé et ne créent aucun mouvement financier. Chaque import est audité et ne crée jamais de mouvement de trésorerie. Le moteur de suggestions classe jusqu'à cinq mouvements candidats par ligne, avec un score de confiance et les raisons (date, montant, sens, devise). Il exclut les mouvements déjà rapprochés. Une suggestion approchante reste non validable : seul un rapprochement strictement exact peut être confirmé manuellement, sans acceptation automatique. Les justificatifs joints et les ajustements contrôlés restent des évolutions distinctes. Les transferts internes sont rapprochés indépendamment sur chacun des deux comptes.




## Justificatifs et dossiers d'écarts des rapprochements bancaires

Les justificatifs de rapprochement réutilisent le coffre documentaire privé existant : une preuve référence une version immuable de document, dans la même organisation. Le fichier n'est ni copié dans un bucket public ni dupliqué dans le registre bancaire. Un justificatif peut être rattaché à une session entière ou à une ligne précise. Les associations sont immuables, auditées et interdites sur une session clôturée.

Les écarts sont suivis dans un registre d'investigation séparé. Chaque dossier conserve sa catégorie, son titre, ses détails, son auteur, son état et, après décision, une note de résolution ou de classement ainsi que l'identité du responsable et l'horodatage. Seuls les responsables financiers peuvent ouvrir ou traiter un dossier. Les écritures directes depuis le navigateur sont interdites.

La résolution ou le classement d'un dossier ne crée, ne corrige et ne modifie aucun mouvement de trésorerie. Les frais, erreurs de montant, mouvements inconnus et doublons doivent d'abord être traités dans le registre financier approprié ; le rapprochement strict et ses contrôles de clôture restent inchangés. Un dossier d'écart ne constitue jamais une autorisation de forcer la clôture.


## Affectations partielles et groupées

Une ligne de relevé peut être couverte par plusieurs mouvements existants, et un mouvement peut être réparti entre plusieurs lignes du relevé. Chaque allocation conserve son montant exact en unités mineures, sa source, son auteur et son horodatage. Les allocations sont sérialisées par mouvement et contrôlées pour empêcher tout dépassement du montant disponible de la ligne ou du mouvement.

Les responsables peuvent retirer une allocation tant que la session reste ouverte ; cette opération restaure les montants disponibles et laisse une trace d'audit. Les suggestions affichent le reliquat disponible. La clôture exige que chaque ligne soit entièrement affectée et que chaque mouvement du grand livre de la période soit intégralement réparti. Les règles de compte, de date, de sens et de devise restent strictes. Aucun mouvement financier n'est créé ou modifié : seule l'affectation de rapprochement est enregistrée.

## Budgets et engagements d'approvisionnement

Le suivi budgétaire sépare désormais trois réalités : les dépenses fournisseurs approuvées hors bon de commande, les engagements restant sur les bons de commande approuvés/émis, et les décaissements effectivement enregistrés. Une facture liée à un bon de commande ne doit pas être comptée deux fois : son montant approuvé est réparti proportionnellement entre les catégories des lignes de la commande, puis déduit du reliquat de commande ; il n'est donc pas compté deux fois. Les bons annulés, rejetés ou encore à l'état de brouillon ne consomment pas l'enveloppe.

Les engagements de commande sont ventilés par catégorie à partir de la catégorie de l'article du catalogue ; les lignes sans catégorie exploitable sont classées dans « autres ». La devise et la date d'émission du bon déterminent le budget auquel il est comparé. Le tableau de performance expose le total engagé, la part provenant des commandes et les paiements réellement effectués. Le détail par commande montre le montant commandé, le montant facturé et le reliquat estimé.

Les vues `expense_budget_performance` et `expense_budget_purchase_order_detail` utilisent `security_invoker` et s'appuient sur les politiques RLS des tables sources. Les budgets restent des plafonds de planification et de contrôle ; ils ne constituent ni une réservation de trésorerie ni une écriture comptable.



## Prévisions de trésorerie

La page de prévision est une projection distincte du journal des mouvements et des soldes bancaires. Elle utilise le solde des comptes actifs comme point de départ, les créances ouvertes issues des factures et les dépenses approuvées restant à payer. Les échéances absentes sont signalées et ne sont pas positionnées arbitrairement. Les échéances dépassées sont ramenées à la date du jour pour la projection, sans modifier les documents sources.

Les scénarios permettent de moduler les encaissements et décaissements attendus et de simuler un retard client. Ces paramètres sont locaux à l'affichage et ne sont ni enregistrés comme opérations, ni comptabilisés. Les vues hebdomadaire et mensuelle présentent les flux par période, le solde cumulé, le point bas projeté et l'export CSV. Les prévisions sont séparées par devise : les soldes, créances et charges en XOF, EUR, USD ou toute autre devise ISO 4217 ne sont jamais additionnés ni convertis implicitement. Les montants sont calculés en unités monétaires mineures avec des entiers exacts ; les conversions flottantes ne sont utilisées que pour les proportions graphiques bornées. L'export présente les montants formatés dans la devise du compte.

La projection reste indicative : une facture émise ne garantit pas son encaissement, une dépense approuvée n'est pas encore un décaissement, et un solde projeté ne constitue jamais un solde bancaire constaté. Les transferts entre comptes ne modifient pas la trésorerie consolidée et ne doivent pas être comptés comme flux externes.

## Synchronisation des banques et portefeuilles

Aucune connexion bancaire directe n'est déclarée active à ce stade. La synchronisation exige un agrégateur qui couvre explicitement le pays et l'établissement concernés, une autorisation révocable par l'utilisateur, une gestion sécurisée des jetons, un curseur de synchronisation idempotent et une procédure de rapprochement avant attribution au grand livre. L'import de relevés reste la méthode prise en charge tant que cette couverture n'est pas vérifiée.

Les API de paiement et de transfert Mobile Money ne sont pas des API d'agrégation de comptes bancaires : recevoir un webhook de paiement ne permet pas de lire l'historique complet d'un compte bancaire ou d'un portefeuille. Toute intégration future devra distinguer les paiements initiés par PACTORA, les règlements confirmés par le prestataire et les mouvements de relevé effectivement synchronisés.