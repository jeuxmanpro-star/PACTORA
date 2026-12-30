# PACTORA — registre contractuel allégé

Date : 30 décembre 2026  
Branche : `main`

## Objectif

Séparer l'écran de repérage des contrats du dossier détaillé, sans supprimer de capacité métier. Le registre est un point d'entrée ; le dossier individuel reste l'espace de gestion des obligations, preuves, approbations et événements.

## Changements livrés

- Les cartes du registre n'embarquent plus les formulaires et listes détaillées d'obligations, de preuves et d'approbation.
- Le registre conserve les informations de repérage : numéro, titre, contrepartie, type, statut, valeur et dates.
- Le changement de statut reste accessible depuis le registre.
- Chaque carte renvoie clairement vers le dossier complet.
- Les formulaires et vues détaillées restent dans `contracts/[contractId]/page.tsx`, avec leur pagination indépendante.
- Les lectures des approbations, documents et versions de documents ont été retirées du registre : elles restent utiles au dossier détaillé, pas à la liste de repérage.
- Accord Graph ne charge désormais que les 12 contrats visibles dans sa visualisation, avec uniquement les colonnes utilisées par le graphe.
- Les lectures du graphe sont déplacées dans un composant serveur asynchrone placé derrière une frontière `Suspense` dédiée. Le registre, les compteurs et la file d'échéances ne sont plus bloqués par ces deux lectures secondaires.
- Le fallback de la carte annonce clairement son chargement ; en cas d'erreur, il explique que le registre et les dossiers restent disponibles.
- Les compteurs globaux et la file des échéances prioritaires restent fournis par les RPC existantes, qui contrôlent le rôle et le périmètre de l'organisation.

## Impact technique attendu

- Trois lectures réseau dossier-only supprimées du registre.
- Les requêtes obligations/preuves sont désormais limitées aux identifiants des 12 contrats représentés par Accord Graph.
- Les requêtes du graphe sont exécutées indépendamment du rendu du registre et peuvent être diffusées après le contenu principal.
- Les champs de description, montant, responsable, référence d'URL et horodatage non nécessaires au graphe ne sont plus transférés dans le registre.
- Le HTML du registre n'instancie plus les formulaires d'obligation, d'approbation et de preuve pour chaque contrat.
- La taille exacte du gain doit encore être mesurée sur un jeu de données représentatif ; aucun pourcentage de performance n'est revendiqué.

## Recherche et choix d'architecture

- Next.js recommande de placer les lectures dans les composants qui en ont besoin et d'utiliser des limites Suspense ciblées pour éviter de bloquer l'ensemble d'une route : https://nextjs.org/learn/dashboard-app/streaming
- Les modèles de registre et de dossier détaillé sont volontairement séparés : les listes paginées gardent une charge de lecture maîtrisée, tandis que le dossier reste la surface complète de travail.
- Aucun kit UI tiers n'a été copié. Les patterns ont été adaptés à l'architecture, aux permissions et aux composants déjà présents dans PACTORA.

## Fichiers

- `src/app/app/[organizationId]/contracts/page.tsx`
- `src/app/app/[organizationId]/contracts/contracts-register-performance.test.ts`
- `src/app/app/[organizationId]/contracts/workspace-accord-graph-section.tsx`

## Commits

- `bff33259ca88db5f4a4b67482c4c77682ed462e0` — registre sans formulaires imbriqués
- `ccf6e99347626fd9e2aeb88a688b5d6fb56efec4` — lectures Accord Graph limitées aux contrats visibles
- `621072825df02c5a2bf8d8d5b6424689ae333472` — tests initiaux de non-régression
- `cd85af19681e2f1504925fbd658a6acd1ac4e577` — extraction de la section asynchrone Accord Graph
- `456283328ced904ea628d50f72ce93bf695a1453` — streaming de la carte sous Suspense
- `3f8fbea619502a08853c34f5c8a9f2c8f983798f` — tests du chargement indépendant

## Validation et limites

- Les tests de contrat ont été ajoutés ; leur exécution CI doit être vérifiée sur le dernier commit.
- Une recette visuelle reste nécessaire sur desktop et mobile.
- Les parcours d'approbation, de modification d'obligations et d'ajout de preuves doivent être validés sur un environnement de test avec plusieurs rôles.
