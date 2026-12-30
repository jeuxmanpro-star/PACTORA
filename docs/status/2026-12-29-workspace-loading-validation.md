# PACTORA — validation du chargement du workspace

Date : 29 décembre 2026

## Bloc livré sur main

Ajout de `src/app/app/workspace-loading.test.ts` pour verrouiller les propriétés essentielles du fallback de streaming de l’espace de travail :

- le conteneur principal annonce un état occupé et possède un nom accessible ;
- le texte de chargement est exposé comme statut poli ;
- les formes purement décoratives du squelette restent masquées aux technologies d’assistance ;
- l’identité violet-bleu et le thème sombre restent présents ;
- les animations sont neutralisées lorsque `prefers-reduced-motion: reduce` est activé, sans supprimer le retour visuel de chargement.

Le composant testé est `src/app/app/loading.tsx`, et ses styles sont dans `src/app/workspace-loading.css`.

## Références de conception

- Next.js — `loading.tsx` fournit un fallback immédiat et permet le streaming des segments de route : https://nextjs.org/docs/app/getting-started/linking-and-navigating
- Next.js — convention `loading.js` et limites Suspense : https://nextjs.org/docs/app/api-reference/file-conventions/loading
- MDN — `aria-busy` signale qu’une région est en cours de mise à jour : https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-busy
- MDN — `role="status"` expose un message d’état avec une annonce polie : https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Roles/status_role

## Validation

Le test de régression est ajouté. Son exécution dans GitHub Actions doit encore être vérifiée sur le SHA exact ; ce document ne prétend pas que la CI a déjà réussi.

## Suite du chantier

- vérifier le run CI du SHA courant ;
- corriger les échecs réellement remontés ;
- poursuivre la recette responsive et clavier du workspace ;
- valider les parcours métier critiques avant de considérer le produit prêt pour publication.
