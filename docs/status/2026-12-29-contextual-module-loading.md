# UX phase — contextual loading states

Date: 29 décembre 2026

## Livré sur main

Ajout de fallbacks de navigation dédiés à 47 routes métier, studios et espace personnel :
- Studio analytique : indicateurs et graphiques.
- Comptabilité : journaux et balances.
- CRM : contacts et opportunités.
- Documents : bibliothèque documentaire.
- Marketplace .pact : catalogue communautaire.
- Budgets, trésorerie, dépenses, achats, créances, contrats et signatures.
- Paramètres, équipe et accès, communications, formulaires et notifications.
- Studios image, logo, modèles, PDF, texte, QR, codes-barres, signature, bordereaux et création.
- Activité, tâches, espace développeur, format .pact, reçus, bons et avoirs.
- Prévisions et rapprochement de trésorerie.
- Coffre privé, finances personnelles, rappels et corbeille personnels.
- Lecture de texte sur image, OCR PDF, gestion de l’abonnement et bibliothèque documentaire réelle (`/files`).

Chaque route réutilise `WorkspaceStudioLoading`, un composant serveur partagé qui fournit un squelette, un libellé de région, `aria-busy` et une annonce `role=status`. Le fallback général de l'espace de travail reste le filet de sécurité pour les autres routes.

## Pourquoi cette architecture

Next.js documente `loading.tsx` comme convention de streaming par segment. Les fallbacks sont immédiatement affichables, tandis que le layout partagé reste interactif. Les frontières imbriquées sont appropriées lorsque des modules ont des profils de chargement et des contenus différents. Voir :
- https://nextjs.org/docs/app/api-reference/file-conventions/loading
- https://nextjs.org/docs/app/getting-started/linking-and-navigating
- https://nextjs.org/learn/dashboard-app/streaming

## Validation

Un test de contrat paramétré vérifie les 47 routes, leur fallback partagé et leur libellé fonctionnel pertinent. La CI du HEAD doit être verte avant de considérer la phase validée. Les mesures réelles de Core Web Vitals et l'audit visuel mobile restent à effectuer après un déploiement accessible.
