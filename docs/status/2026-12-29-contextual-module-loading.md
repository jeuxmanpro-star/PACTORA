# UX phase — contextual loading states

Date: 29 décembre 2026

## Livré sur main

Ajout de fallbacks de navigation dédiés à cinq modules à forte valeur opérationnelle :
- Studio analytique : indicateurs et graphiques.
- Comptabilité : journaux et balances.
- CRM : contacts et opportunités.
- Documents : bibliothèque documentaire.
- Marketplace .pact : catalogue communautaire.

Chaque route réutilise `WorkspaceStudioLoading`, un composant serveur partagé qui fournit un squelette, un libellé de région, `aria-busy` et une annonce `role=status`. Le fallback général de l'espace de travail reste le filet de sécurité pour les autres routes.

## Pourquoi cette architecture

Next.js documente `loading.tsx` comme convention de streaming par segment. Les fallbacks sont immédiatement affichables, tandis que le layout partagé reste interactif. Les frontières imbriquées sont appropriées lorsque des modules ont des profils de chargement et des contenus différents. Voir :
- https://nextjs.org/docs/app/api-reference/file-conventions/loading
- https://nextjs.org/docs/app/getting-started/linking-and-navigating
- https://nextjs.org/learn/dashboard-app/streaming

## Validation

Un test de contrat vérifie que chaque route prioritaire possède son propre fallback et un libellé fonctionnel pertinent. La CI du HEAD doit être verte avant de considérer la phase validée. Les mesures réelles de Core Web Vitals et l'audit visuel mobile restent à effectuer après un déploiement accessible.
