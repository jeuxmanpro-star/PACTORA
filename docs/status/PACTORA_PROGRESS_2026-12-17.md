# PACTORA — audit d'avancement global

**Date du relevé : 17 décembre 2026 (UTC)**  
**Référence de code validée pour l'aperçu :** `a71757c649f568cac4d5bc93a922b0962f8f0cca`  
**Branche de relevé/aperçu :** `preview/pactora-audit-2026-12-17`

## Indicateurs exécutifs

| Indicateur | État au relevé |
|---|---:|
| Avancement global estimé du produit, toutes branches confondues | **43 %** |
| Code réellement présent sur `main` (maturité d'intégration estimée) | **5 %** |
| Fichiers suivis sur `main` | 7 blobs (17 entrées d'arborescence) |
| Fichiers suivis sur la chaîne validée jusqu'à PR #117 | 211 blobs |
| Pull requests ouvertes | 114 |
| Pull requests fusionnées | 0 |
| Pull requests fermées non fusionnées | 9 |
| Dernière tranche cohérente entièrement validée | PR #117 — CI verte |

Les deux pourcentages sont des estimations de pilotage, pas des mesures de lignes de code. Le taux global pondère la couverture fonctionnelle, la maturité serveur, la sécurité, les tests et la cohérence des dépendances. Le taux `main` mesure le niveau de consolidation dans la branche principale. **Une PR ouverte ou un déploiement Preview ne compte pas comme une intégration en production.**

## Ce qui existe déjà dans les branches de travail

### Socle de plateforme
- Application Next.js, architecture modulaire, authentification et espaces organisationnels.
- Isolation multi-tenant, rôles, politiques RLS, stockage privé et journalisation/audit.
- Paramètres d'organisation, membres et gestion des accès.
- Socle documenté dans les décisions d'architecture et les matrices de sécurité.

### Commerce, finance et trésorerie
- Contacts clients/fournisseurs et gestion du cycle de vie.
- Devis, factures, reçus, avoirs, paiements et remboursements dans les tranches commerciales.
- Dépenses, budgets, trésorerie et contrôles de cohérence financière.
- Commandes fournisseurs, réception, contrôle qualité, rapprochement à trois voies, demandes de prix et litiges fournisseurs.
- Nouvelle tranche #120 : registre d'avoirs fournisseurs et allocations budgétaires.

### Documents et coffre personnel
- Gestion documentaire, versions privées, intégrité/checksum, audit et liens vers les documents commerciaux.
- Recherche, filtres, corbeille, export et rappels d'expiration dans les branches personnelles.
- #113 : modification sécurisée des métadonnées.
- #118 : dossiers privés et étiquettes personnalisées.
- #124 : vues enregistrées et opérations groupées atomiques (jusqu'à 100 documents), CI encore en cours au moment du relevé.

### Pactora Sign, tampons et vérification
- Parcours de signature multi-signataires, invitations, import/nettoyage de signatures, bibliothèque privée.
- Placement PDF multi-pages, finalisation du PDF signé et dossier de preuves.
- Vérification publique révocable de l'intégrité des PDF.
- Studio de tampons et placement multiple sur plusieurs pages (#116).
- Ces composants restent répartis dans des PR empilées ; ils ne sont pas consolidés sur `main`.

### Confiance institutionnelle et sécurité
- Dossiers de preuves, console de revue, gestion des réviseurs, SLA et escalades.
- Gouvernance et réaffectation contrôlée, intelligence de sécurité, incidents.
- #119 : correction de non-divulgation empêchant l'énumération de preuves privées.
- #121 : cycle de revue institutionnelle.
- #122 : gestion des incidents de sécurité par les superviseurs.

### Tâches, notifications et automatisations
- Centre de tâches, rappels, boîte de notifications, discussions et liens aux dossiers métier.
- Moteur d'automatisation multi-tenant, outbox transactionnelle, règles versionnées, exécutions et reprise contrôlée.
- PR #117 ajoute les événements de cycle de vie des tâches et les événements d'échéance `task.due_soon` / `task.overdue`, avec idempotence.
- **PR #117 : CI entièrement verte** sur le HEAD `a71757c` : PostgreSQL/sécurité, typecheck, lint, tests unitaires, build de production et Supabase Auth/RLS/Storage.

### Analytique et expérience visuelle
- Studio visuel de documents, moteur de graphiques et variations de visualisation en cours.
- #115 : système de conception documentaire, analytique et rendu de graphiques.
- #123 : studio de présentation et variations de graphiques.
- **Réserve :** la CI de #123 a échoué au typecheck sur le HEAD contrôlé ; lint, tests et build ont été ignorés ensuite. Cette tranche n'est donc pas validée.

### Résilience mobile
- #111 ajoute une stratégie PWA de résilience hors ligne orientée confidentialité ; validation finale à confirmer.

## Contrôles CI récents

- **PR #117 — réussite complète :** run `49970517807`, commit `a71757c`.
- **PR #123 — échec TypeScript :** run `49971042530`, commit `90b390e`. Les étapes aval ont été ignorées ; le job Supabase était encore en cours lors du contrôle.
- **PR #124 — en cours :** run push `49971277743` au moment du relevé.
- Les autres PR doivent être évaluées individuellement sur leur HEAD courant ; leur existence ou leur statut `mergeable` ne vaut pas validation CI.

## Éléments non consolidés ou restant à construire

1. Intégrer les chaînes de PR par ordre de dépendance et résoudre les divergences entre branches ; aucune PR n'est fusionnée à ce relevé.
2. Consolider les domaines Sign et vérification avec le moteur d'automatisation, puis connecter les événements aux vraies transitions métier.
3. Terminer et valider le studio de présentation/graphique après correction TypeScript.
4. Finaliser la chaîne d'abonnement, facturation SaaS, échecs de paiement et quotas d'usage.
5. Compléter les API publiques, webhooks, intégrations externes, assistance, administration et observabilité de production.
6. Exécuter une campagne d'intégration bout en bout sur une branche de release unifiée, avec les migrations et variables d'environnement réelles.
7. Faire une validation UX complète desktop/tablette/mobile et les contrôles de sécurité préproduction.

## État de consolidation et déploiement

- `main` reste la branche principale et n'a pas reçu les PR de cette chaîne de développement.
- Le relevé GitHub indique 114 PR ouvertes, 9 fermées et 0 fusionnée.
- Le projet Vercel `pactora-preview` est un projet d'aperçu (`live: false`), sans domaine de production affecté. Le dernier déploiement READY observé était sur l'ancienne branche `feature/pactora-public-demo-v1`, commit `3609447`.
- Le premier essai de déploiement de la chaîne #117 a été rejeté : le plan Vercel Hobby n'accepte pas le cron `*/5 * * * *` (limite d'une exécution quotidienne).
- **Cette branche d'aperçu retire uniquement l'enregistrement cron de cinq minutes** pour permettre la compilation Preview sur Hobby. La route du worker reste dans le code, mais elle ne sera pas déclenchée automatiquement sur cet aperçu. Les deux crons quotidiens préexistants sont conservés.
- Ce contournement est strictement limité à la branche `preview/pactora-audit-2026-12-17`. Il ne doit pas être repris dans une branche de release/production sans décision explicite sur le plan Vercel et la fréquence du worker.

## Règle de livraison

Aucune fusion vers `main`, aucune migration de base distante et aucun déploiement de production n'est autorisé par ce relevé. Les aperçus Vercel servent uniquement à inspecter l'interface et le comportement de la branche sélectionnée.


## Addendum de validation — 17 décembre 2026, 03:59 UTC

- **PR #123 :** le job Supabase Auth/RLS/Storage a finalement réussi ; le job Build & Quality reste en échec au typecheck. La PR n'est donc toujours pas validée.
- **PR #124 :** les deux jobs CI ont échoué. Le contrôle statique échoue sur une erreur de syntaxe JavaScript dans `scripts/check-migrations.mjs` autour de la ligne 760 (`aria-live` mal échappé). Le test d'intégration PostgreSQL/Supabase échoue pendant l'application de `20261217000200_personal_saved_views_and_bulk_lifecycle.sql` : la fonction `enforce_personal_saved_view_limit()` ouvre son corps avec `as $` au lieu du délimiteur dollar attendu. Ces deux défauts doivent être corrigés avant de compter #124 comme validée.
- **PR #125 :** le déploiement Vercel Preview est READY. Son contrôle statique CI échoue parce que cette branche de démonstration retire volontairement le cron de cinq minutes ; le contrat statique de production continue de l'exiger. Le job Auth/RLS/Storage était encore en cours au dernier contrôle. Cette PR est une branche d'aperçu, pas une candidate à la fusion/release.
- **Vercel Preview :** le build Next.js s'est achevé avec succès. Avertissements non bloquants : ordre de l'import CSS Google Fonts et type `Contract` inutilisé dans la page contrat.


### Configuration du Preview — constat supplémentaire

Le projet Vercel ne possède actuellement, pour Preview, que `NEXT_PUBLIC_APP_URL`. Les variables Supabase suivantes sont absentes : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` et `CRON_SECRET`. Le build est publié, mais les parcours connectés à Supabase (authentification, données et opérations serveur) ne sont pas configurés et ne doivent pas être présentés comme fonctionnels dans cet aperçu. Ajouter les variables dans Vercel > Project Settings > Environment Variables, cible Preview, sans transmettre les valeurs secrètes dans une conversation.
