# Comptabilité générale et grand livre SYSCOHADA

## Périmètre de cette tranche

L’écran `/app/[organizationId]/accounting` (entrée « Comptabilité générale » du shell) connecte un parcours vertical complet : plan de comptes, correspondances explicites, pont comptable des pièces commerciales, balance par devise, journal avec lignes débit/crédit, saisie manuelle équilibrée, création de comptes personnalisés et contre-passation motivée.

Le grand livre reste un outil de tenue comptable interne. Il ne constitue ni une certification fiscale, ni un export FEC, ni une validation juridique des déclarations de l’organisation.

## Unités monétaires et devises

- Tous les montants persistés sont des entiers en unités mineures (`bigint`) accompagnés d’un code devise ISO 4217. En XOF, 1 FCFA = 1 unité mineure (`digits = 0` via `Intl.NumberFormat`) ; en EUR, `1,00 €` = `100` unités mineures.
- Le formulaire de saisie manuelle reçoit des montants exprimés dans la devise choisie (ex. `10,50` EUR). `parseMinorAmount` et le serveur recomputent les unités mineures exactes : aucun flottant binaire n’est utilisé pour calculer les écritures.
- La vue `accounting_trial_balance` groupe les lignes par **compte et devise de la pièce (`j.currency`)**. L’interface filtre par devise (par défaut `organizations.currency_code`, sélecteur par devise) et ne calcule de totaux que sur une seule devise.
- PACTORA n’invente pas de taux de change : la conversion comptable, la réévaluation de clôture et les écarts de change restent hors périmètre tant qu’un référentiel de taux n’est pas conçu. Une facture en EUR comptabilisée dans une organisation dont la devise de référence est XOF produit une ligne de balance EUR distincte, jamais fusionnée avec le solde XOF.

## Correspondances explicites

Les neuf clés de `accounting_account_mappings` sont configurables uniquement par les rôles actifs `owner`, `admin`, `manager` via la RPC `set_accounting_account_mapping` :

| Clé | Rôle | Classe / type SQL imposé |
| --- | --- | --- |
| `customer_receivable` | Créances clients (41) | Classe 4, `asset` |
| `sales_revenue` | Produits de vente (70) | Classe 7, `income` |
| `output_tax` | Taxes collectées (44) | Classe 4, `liability` |
| `cash` | Caisse (57) | Classe 5, `asset` |
| `bank` | Banque (52) | Classe 5, `asset` |
| `mobile_money` | Monnaie électronique (55) | Classe 5, `asset` |
| `card_clearing` | Compensation cartes | Classe 5, `asset` |
| `cheque_clearing` | Compensation chèques | Classe 5, `asset` |
| `other_treasury` | Autres modes de trésorerie | Classe 5, `asset` |
| `supplier_payable` | Dettes fournisseurs (40) | Classe 4, `liability` |
| `expense_cost` | Achats et charges (60) | Classe 6, `expense` |

`install_syscohada_chart` installe les comptes principaux des classes 1 à 8 sans écraser un code déjà présent. `create_accounting_account` permet de créer des subdivisions numériques de 2 à 12 chiffres (imputables par défaut depuis l’UI).

## Écritures automatiques depuis les pièces commerciales

Le pont est idempotent grâce à la contrainte `(organization_id, source_type, source_id)` de `accounting_source_postings` et à une clé d’idempotence SQL stable `pactora:<source_type>:<source_id>` protégée par verrou consultatif transactionnel et empreinte de charge utile (`post_accounting_journal`).

| Source | Déclencheur | Écriture équilibrée |
| --- | --- | --- |
| `sales_invoice` (facture émise) | Passage à un statut émis (`sent`, `accepted`, `partially_paid`, `paid`, `overdue`) | Débit `customer_receivable` du TTC ; crédit `sales_revenue` du HT ; crédit `output_tax` de la taxe (ligne taxe omise si taxe nulle) |
| `sales_payment` (encaissement) | Insertion dans `sales_payments` | Débit du compte de trésorerie de la méthode ; crédit `customer_receivable` du montant encaissé |
| `sales_credit_note` (avoir émis) | Passage de l’avoir `draft` → `sent` | Débit `sales_revenue` du HT ; débit `output_tax` de la taxe (si > 0) ; crédit `customer_receivable` du TTC de l’avoir |
| `sales_refund` (remboursement client) | Insertion dans `sales_refunds` | Débit `customer_receivable` du remboursement ; crédit du compte de trésorerie de la méthode du remboursement |
| `supplier_expense` (dépense approuvée) | Passage de `draft` à `approved` (ou statut payé ultérieur) | Débit `expense_cost` du TTC ; crédit `supplier_payable` du TTC |
| `expense_payment` (décaissement fournisseur) | Insertion dans `expense_payments` | Débit `supplier_payable` ; crédit du compte de trésorerie correspondant à la méthode de paiement |

Les méthodes `cash`, `bank_transfer`, `mobile_money`, `card`, `cheque` et `other` disposent désormais toutes d’une clé de correspondance explicite (`cheque_clearing` et `other_treasury` étant ajoutées par la migration `20261226000400`). Les dépenses sont comptabilisées après approbation indépendante (règle des quatre yeux) ; les paiements restent des mouvements séparés. Tant que le modèle ne distingue pas explicitement la TVA déductible de la TVA non déductible, le montant TTC est imputé au compte de charge 60 : aucune récupération fiscale n’est supposée. Les anciennes pièces en attente ne sont jamais comptabilisées rétroactivement en doublon : leur ligne de pont conserve son identité et la RPC `process_pending_accounting_postings` rejoue uniquement les lignes `pending_configuration`.

### Cohérence du solde client

Le compte 41 ainsi alimenté vérifie l’identité suivante, testée en PostgreSQL sur un scénario facture + paiement + avoir + remboursement :

```text
solde débiteur du compte client = max(total_facture − avoirs_émis, 0) − (encaissements − remboursements)
```

Exemple testé : facture 11 800, paiement 5 000, avoir 2 360, remboursement 1 000 donnent un solde de compte 41 de **5 440 XOF** dans les deux calculs (le remboursement réouvre la créance du montant rendu, conformément à la formule commerciale du dépôt).

### File d’attente et factures annulées

- Si une correspondance obligatoire manque, la pièce source reste `pending_configuration` avec `last_attempt_at` mis à jour. L’UI affiche le compte exact (non borné à la limite d’affichage), les 10 plus anciennes pièces avec un lien vers la pièce commerciale ou les créances, et le nombre réel de pièces traitées à chaque lot (jusqu’à 200 par clic).
- Les totaux de la pièce source sont vérifiés contre la somme de ses lignes persistées avant comptabilisation (`subtotal + tax_total = total`, en-tête concordant). Un écart bloque l’écriture atomiquement.
- **Inviolabilité d’une facture comptabilisée** : le trigger `sales_documents_guard_posted_invoice_void` refuse le passage direct à `status='void'` tant qu’un journal `source_type='sales_invoice'` de cette facture est encore `posted` (SQLSTATE `23514`). La correction passe alors par un avoir (et un remboursement si nécessaire). Une facture non comptabilisée ou dont l’écriture a été contre-passée peut encore suivre le workflow d’annulation existant.
- Les avoirs déjà émis étaient déjà non annulables par `guard_credit_note_status` (migration `20261213001300`) ; un brouillon d’avoir ne déclenche aucune écriture.

## Saisie manuelle et contre-passation

- **Création de compte** (`create_accounting_account`) : code numérique 2–12 chiffres unique par organisation, libellé 2–160 caractères, classe 1–8, type et sens normal validés. Le code, la classe, la nature et la hiérarchie d’un compte sont immuables en SQL.
- **Saisie manuelle** (`postManualAccountingJournal` -> `post_accounting_journal` avec `source_type='manual'`) : formulaire client avec lignes dynamiques (2 à 20 lignes côté UI, maximum 200 en SQL), totaux et écart en direct. Chaque ligne vise un compte actif et imputable de la même organisation. Les contraintes différées PostgreSQL vérifient au commit au moins deux lignes et `débits = crédits > 0`.
- **Idempotence de saisie** : chaque rendu du formulaire porte un UUID `idempotencyKey`. Une re-soumission identique retourne le journal existant ; la réutilisation de la clé avec une charge différente est refusée (`23505`).
- **Contre-passation** (`reverseAccountingJournalEntry` -> `reverse_accounting_journal`) : motif obligatoire de 3 à 500 caractères (validé côté action) et date d’écriture. La RPC inverse chaque ligne (débit ↔ crédit), borne les notes à 500 caractères (y compris le préfixe de contre-passation), marque l’originale `reversed`, renseigne `reversal_of` et écrit l’événement d’audit `accounting.journal_reversed`. Une pièce ne peut être contre-passée qu’une fois (`unique(reversal_of)` et garde `status='posted'`).

## Sécurité et rôles

- Lecture des comptes, journaux, lignes, correspondances, ponts et balances : membres actifs de l’organisation uniquement via RLS et `public.is_org_member` (vérifié aussi pour `accounting_trial_balance` reconstruite avec `security_barrier=true`).
- Aucun `INSERT`, `UPDATE` ou `DELETE` direct n’est accordé à `authenticated` sur les comptes, journaux, lignes, correspondances ou lignes de pont. Les fonctions SECURITY DEFINER ont un `search_path` fixé et contrôlent `can_manage_org`.
- Les actions serveur vérifient `supabase.auth.getUser()` puis l’appartenance active (`owner`/`admin`/`manager`) sur l’organisation du formulaire, et appellent les RPC avec le client serveur lié au cookie de l’utilisateur. Aucune clé `service_role` n’est utilisée dans les actions ou pages comptables. Les messages d’erreur affichés sont des codes allowlistés, jamais les messages SQL bruts.

### Avoirs et remboursements fournisseurs

Les avoirs fournisseurs et remboursements reçus alimentent le même pipeline de pièces comptables que les ventes et dépenses.

- Un avoir fournisseur débite le compte fournisseur (classe 4) et crédite le compte d'achats/charges (classe 6).
- Un remboursement reçu débite le compte de trésorerie correspondant au mode de réception et crédite le compte fournisseur.
- Les écritures sont idempotentes, équilibrées, datées à la réception et rattachées à leur pièce source.
- Si les correspondances « Fournisseurs », « Achats et charges » ou le compte de trésorerie requis manquent, la pièce reste en attente de configuration et peut être retraitée après paramétrage.

## Limites restantes et prochaines tranches

1. **Fiscalité des achats** : les dépenses approuvées et leurs décaissements sont maintenant comptabilisés. La ventilation TVA déductible/non déductible nécessite un champ explicite de qualification fiscale avant d’alimenter un compte 445 ; aucune déductibilité n’est présumée.
2. **Change** : pas de table de taux, de conversion en devise fonctionnelle, de réévaluation de fin de période ni de compte de pertes/gains de change. La séparation par devise empêche l’erreur d’addition, mais ne remplace pas une conversion SYSCOHADA complète.
3. **Clôture et états de synthèse** : pas encore de journaux de clôture/à-nouveaux, compte de résultat ou balance âgée générée depuis le grand livre. La balance affiche les soldes comptables bruts.
4. **Validation** : migrations et scénarios PostgreSQL/RLS testés sur base jetable ; tests unitaires et actions couverts. Le parcours UI avec une vraie session Supabase hébergée et l’application en production restent des étapes de recette et de déploiement approuvées par le propriétaire.