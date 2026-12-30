# PACTORA — navigation et performance : audit ciblé

Date : 29 décembre 2026  
Branche : `main`  
Base observée : `pactora-dev` (`iuwnpzmosyoeixdtlbae`)  
Fenêtre des journaux : 28 décembre 2026, 08:00–29 décembre 2026, 08:00 UTC.

## Défaut utilisateur reproduit par les journaux

Les journaux PostgreSQL/PostgREST contenaient 12 erreurs `22P02` :

- 6 conversions UUID invalides avec la valeur `analytics` ;
- 6 conversions UUID invalides avec la valeur `notifications`.

La cause est le shell de l'espace de travail : lorsqu'il est rendu depuis le sélecteur d'organisations (`/app`, sans `organizationId`), les liens Analyses et Notifications pointaient vers `/app/analytics` et `/app/notifications`. Next.js interprétait alors ces segments comme le paramètre `[organizationId]`, que le contexte Supabase traite comme un UUID.

## Correction sur main

Dans `src/app/app/workspace-shell.tsx`, les liens Analyses et Notifications sont désormais rendus uniquement lorsqu'une organisation est active. Les liens restent disponibles dans l'espace organisationnel, où les routes existent.

Le layout `src/app/app/[organizationId]/layout.tsx` rejette aussi les segments qui ne respectent pas le format UUID avant tout appel à Supabase : une URL mal formée ne déclenche donc plus une conversion UUID côté PostgreSQL. Le test `src/app/app/workspace-dashboard-contract.test.ts` vérifie les deux protections : navigation conditionnelle et validation du paramètre avant accès à la base.

Vérification statique de la navigation : **38 destinations organisationnelles déclarées, 0 destination sans page ou route correspondante** dans l'arborescence GitHub de `main`.

La correction évite la cause des 12 erreurs historiques ; les journaux consultés précèdent le commit correctif. Une vérification post-déploiement devra confirmer qu'aucune nouvelle erreur du même type ne survient.

## Performance : état mesuré

Supabase Performance Advisor remonte :

- 303 clés étrangères sans index couvrant ;
- 106 index sans scan observé par l'advisor.

Une vérification indépendante du catalogue a trouvé 312 clés étrangères publiques sans index couvrant selon une comparaison stricte de l'ordre des colonnes. L'écart avec le linter montre que les règles de détection ne sont pas strictement identiques ; ces deux nombres ne doivent pas être additionnés.

Les compteurs `pg_stat_user_tables` montrent actuellement de très petits volumes de données (la plupart des tables avec 0–1 ligne estimée). Les compteurs d'index et de scans ne sont donc pas représentatifs d'une charge réelle de production. **Aucun index n'a été ajouté ni supprimé** : ajouter des centaines d'index sans requêtes chaudes ni mesure de charge augmenterait les coûts d'écriture et de stockage sans bénéfice prouvé.

L'extension `pg_stat_statements 1.11` est installée. Son extraction montre que les premières lignes sont dominées par l'introspection du schéma, les outils Supabase et les tests d'intégration ; aucune requête métier réellement chaude ne ressort avec le volume actuel. Sur la fenêtre de journaux analysée, aucune erreur HTTP 5xx à la gateway, aucune erreur d'exécution Edge Function et aucun avertissement/échec Auth n'ont été trouvés.

Le prochain test utile est un parcours de charge staging avec k6, puis comparaison des requêtes lentes et plans `EXPLAIN`.

## Références techniques consultées

- Supabase Production Checklist : https://supabase.com/docs/guides/deployment/going-into-prod
- Supabase Performance Advisor : https://supabase.com/docs/guides/observability/advisors
- Supabase logs / slow queries : https://supabase.com/docs/guides/observability/log-slow-queries
- Supabase log fields : https://supabase.com/docs/guides/observability/log-field-reference

## Limites de validation

- Correction de code et test ajoutés à `main`.
- La CI associée au SHA de correction doit finir avant de déclarer le test validé.
- Aucune migration, aucun index et aucun réglage de production n'a été modifié.
- Les journaux de la fenêtre auditée sont historiques ; la vérification après mise en ligne reste à faire.
