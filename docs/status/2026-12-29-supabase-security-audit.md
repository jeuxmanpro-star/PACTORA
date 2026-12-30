# PACTORA — audit de sécurité Supabase ciblé

Date : 29 décembre 2026  
Projet contrôlé : `pactora-dev` (`iuwnpzmosyoeixdtlbae`)  
Périmètre : contrôles en lecture seule sur PostgreSQL et les advisories Supabase.  
Ce document ne constitue pas une validation de production.

## Résultats observés

### Tables RLS sans politique

La requête catalogue sur les tables du schéma `public` identifie **37 tables RLS activées sans politique**.

Un second contrôle des privilèges directs confirme :

- 37 tables avec RLS activé ;
- 0 privilège direct SELECT, INSERT, UPDATE ou DELETE accordé à `anon` ou `authenticated` sur ces tables.

Ces tables ne sont donc pas exposées directement aux rôles clients par les privilèges vérifiés. Le dépôt possède déjà un garde-fou d'intégration dans `scripts/db-integration/rls-no-policy-access.sql`, qui vérifie également TRUNCATE, REFERENCES et TRIGGER. Ne pas ajouter de politiques génériques à ces tables internes : elles sont volontairement inaccessibles directement et sont utilisées par des fonctions privilégiées contrôlées.

### Fonctions SECURITY DEFINER

Les advisories Supabase du projet de développement signalent :

- 31 fonctions exécutables par `anon` ;
- 162 fonctions exécutables par `authenticated`.

Ces nombres sont des surfaces d'exposition à examiner, pas la preuve que chaque fonction est vulnérable. Le dépôt contient une allowlist explicite des endpoints anonymes dans `scripts/db-integration/public-definer-allowlist.sql` : API v1 protégée par secret, signature publique par jeton, portails fournisseurs par invitation et liens de partage à jeton.

Le contrôle du catalogue a identifié exactement **22 RPC Marketplace SECURITY DEFINER exécutables par authenticated** avec `search_path=public`. La migration `20261229114000_pin_marketplace_rpc_search_paths.sql` a ensuite été appliquée au projet de développement `pactora-dev`. Un contrôle SQL global supplémentaire sur le schéma `public` confirme que les 31 fonctions SECURITY DEFINER exécutables par `anon` et les 162 exécutables par `authenticated` ont toutes un chemin approuvé (`search_path=''` ou `pg_catalog, public`) : **0 fonction exposée avec un chemin non épinglé**. Cela valide le pinning du chemin, pas à lui seul l'innocuité métier de chaque endpoint anonyme ; leur exposition reste encadrée par l'allowlist et leurs secrets/jetons. Une vérification SQL post-migration a confirmé le pinning des RPC Marketplace. La fonction `set_marketplace_commerce_policy(integer)` conserve volontairement son `search_path` vide, comme l'exige sa migration antérieure et le test dédié. La migration générique a été corrigée pour ne pas écraser cette exception ; une migration corrective restaure ce chemin vide sur `pactora-dev`. Le test `public-definer-allowlist.sql` refuse désormais tout chemin non approuvé pour les fonctions SECURITY DEFINER appelables par les rôles clients.

### Protection des mots de passe compromis

Supabase signale que la protection contre les mots de passe compromis est désactivée. La documentation actuelle précise que cette protection via HaveIBeenPwned est disponible sur les plans Pro et supérieurs ; le réglage se trouve dans Authentication → Sign In / Providers → Email. Le plan Supabase du projet n'a pas été confirmé pendant cet audit. Aucun changement de configuration Auth n'a été effectué : vérifier le plan avant de chercher à activer ce réglage. Sur un plan qui ne l'inclut pas, conserver au minimum une longueur minimale robuste, des exigences de complexité raisonnables, la confirmation d'adresse e-mail et une limitation anti-abus. Ce réglage n'est pas remplacé par une migration SQL.

### Storage privé

Le catalogue de Storage du projet contient **7 buckets PACTORA et les 7 sont privés**. Les deux buckets organisationnels contrôlés séparément ont aussi leurs restrictions attendues :

- `organization-brand-assets` : 8 MiB maximum et liste MIME explicite (PNG, JPEG, WebP, PDF, JSON).
- `organization-generated-documents` : 20 MiB maximum et PDF uniquement.

Les six politiques d'accès des deux buckets organisationnels sont présentes et liées à `organization_memberships` ; aucune politique Storage anonyme ne cible ces deux buckets. Le contrôle des politiques confirme aussi que les buckets documentaires, financiers, personnels, Marketplace et tampons ont des prédicats de bucket explicites. L'unique exception anonyme observée est l'upload INSERT d'une pièce jointe fournisseur dans `pactora-private-documents`, protégé par le ticket à usage limité `can_upload_supplier_rfq_object`.

Le garde-fou `scripts/db-integration/storage-policy-catalog.sql` a été étendu pour inclure les deux buckets organisationnels, leurs limites MIME/taille et leurs politiques de rôle/tenant. Les assertions équivalentes ont été exécutées en lecture seule sur le projet connecté : 7 buckets privés, 6 politiques organisationnelles tenant-scoped, 0 politique anonyme sur les buckets organisationnels et les deux configurations de bucket conformes. Le script d'intégration complet reste à exécuter dans la CI sur un SHA stable.

### Performance et santé

Les contrôles Supabase `get_issues` de type performance et health n'ont retourné aucune issue de sévérité warning dans cette vérification. Cela ne remplace pas une mesure de latence, une analyse de requêtes lentes ou un test de charge.

## Décisions

1. Ne pas révoquer globalement l'exécution des 31 endpoints anonymes : vérifier leurs secrets/jetons, leurs limites, leurs contrôles d'organisation et leurs tests négatifs.
2. Ne pas ouvrir les 37 tables internes sans politique : conserver l'absence de privilèges clients et le test de non-régression existant.
3. Migration de pinning Marketplace appliquée au projet de développement ; 21 RPC utilisent `pg_catalog, public` et la RPC d'administration de commission conserve `search_path=''`. La CI a révélé cette exception et les migrations ont été corrigées. Rejouer les tests d'intégration sur un SHA CI stable avant toute application en production.
4. Activer la protection des mots de passe compromis dans Auth après validation de la configuration.
5. Poursuivre l'audit Storage par bucket, type MIME, taille maximale, politiques d'objets, chemins locataires et scénarios de suppression/rétention.

## État d'exécution

- Les requêtes de catalogue et de vérification décrites ici étaient en lecture seule.
- Deux migrations de pinning ont bien été appliquées au projet de développement `pactora-dev` (`20261229114023_pin_marketplace_rpc_search_paths` et `20261229114140_restore_marketplace_policy_empty_search_path`). Elles n'ont pas été appliquées à un environnement de production.
- Aucun secret, réglage Auth, bucket ou privilège d'accès n'a été modifié pendant cet audit.
- La CI du SHA courant doit être confirmée avant de déclarer les tests verts.

## Références

- Supabase Database Linter : https://supabase.com/docs/guides/database/database-linter
- Supabase Row Level Security : https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase production checklist : https://supabase.com/docs/guides/security/production-checklist
- Supabase password security (plan Pro et supérieur) : https://supabase.com/docs/guides/auth/password-security
- Supabase Storage access control : https://supabase.com/docs/guides/storage/security/access-control
- Supabase Storage bucket restrictions : https://supabase.com/docs/guides/storage/buckets/creating-buckets
