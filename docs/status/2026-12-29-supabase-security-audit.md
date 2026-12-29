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

Le contrôle du catalogue a identifié exactement **22 RPC Marketplace exécutables par authenticated** dont le réglage est encore `search_path=public` dans la base connectée. La migration `20261229114000_pin_marketplace_rpc_search_paths.sql` est présente sur `main` et remplace ce réglage par `pg_catalog, public`. Elle n'était pas encore appliquée au projet de développement lors de ce contrôle. Le test `public-definer-allowlist.sql` refuse désormais tout chemin non approuvé pour les fonctions SECURITY DEFINER appelables par les rôles clients.

### Protection des mots de passe compromis

Supabase signale que la protection contre les mots de passe compromis est désactivée. Aucun changement de configuration Auth n'a été effectué : cette option doit être activée dans la configuration Auth du projet après vérification de sa disponibilité et de son impact sur les utilisateurs. Ce réglage n'est pas remplacé par une migration SQL.

### Performance et santé

Les contrôles Supabase `get_issues` de type performance et health n'ont retourné aucune issue de sévérité warning dans cette vérification. Cela ne remplace pas une mesure de latence, une analyse de requêtes lentes ou un test de charge.

## Décisions

1. Ne pas révoquer globalement l'exécution des 31 endpoints anonymes : vérifier leurs secrets/jetons, leurs limites, leurs contrôles d'organisation et leurs tests négatifs.
2. Ne pas ouvrir les 37 tables internes sans politique : conserver l'absence de privilèges clients et le test de non-régression existant.
3. Appliquer la migration de pinning des 22 RPC Marketplace uniquement dans un environnement de test/staging autorisé, puis vérifier le résultat avec les advisories et les tests SQL avant toute application en production.
4. Activer la protection des mots de passe compromis dans Auth après validation de la configuration.
5. Poursuivre l'audit Storage par bucket, type MIME, taille maximale, politiques d'objets, chemins locataires et scénarios de suppression/rétention.

## État d'exécution

- Toutes les requêtes décrites ici étaient en lecture seule.
- Aucune migration n'a été appliquée au projet Supabase connecté.
- Aucun secret, réglage Auth, bucket ou privilège n'a été modifié.
- La CI du SHA courant doit être confirmée avant de déclarer les tests verts.

## Références

- Supabase Database Linter : https://supabase.com/docs/guides/database/database-linter
- Supabase Row Level Security : https://supabase.com/docs/guides/database/postgres/row-level-security
- Supabase production checklist : https://supabase.com/docs/guides/security/production-checklist
- Supabase password security : https://supabase.com/docs/guides/auth/password-security
