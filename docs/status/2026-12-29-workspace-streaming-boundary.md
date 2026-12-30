# Workspace authorization streaming — 29 décembre 2026

## Changement

L'accès à une organisation reste contrôlé côté serveur, mais la résolution de session et d'adhésion est désormais exécutée dans un composant serveur asynchrone placé sous une frontière React Suspense.

- Le segment organisation valide toujours le format UUID avant toute requête.
- Le composant `OrganizationAccessGate` conserve le contrôle de session et l'exigence d'une adhésion active.
- Le fallback de chargement PACTORA s'affiche pendant la résolution du contexte d'accès, au lieu d'attendre que le layout asynchrone termine.
- Les vérifications restent côté serveur ; aucune clé, donnée financière ou donnée d'organisation n'est déplacée dans le navigateur.

## Recherche et fondement technique

La documentation Next.js App Router recommande `loading.tsx` et les frontières Suspense pour afficher immédiatement un état de chargement pendant le rendu d'un segment. Elle précise également qu'un accès runtime/uncached dans un layout peut bloquer le fallback du même segment. La frontière Suspense explicite autour du contrôle d'accès répond à ce cas sans supprimer le contrôle d'accès.

Sources :
- https://nextjs.org/docs/app/api-reference/file-conventions/loading
- https://nextjs.org/docs/app/getting-started/linking-and-navigating
- https://nextjs.org/docs/app/getting-started/fetching-data

## Vérification

Un test de contrat protège le fallback, la validation UUID et les contrôles serveur d'authentification/adhésion. Le résultat CI doit être vérifié sur le HEAD final avant de qualifier la phase de validée.
