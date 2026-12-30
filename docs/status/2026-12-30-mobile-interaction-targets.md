# PACTORA — confort des interactions mobiles

Date : 30 décembre 2026  
Branche : `main`

## Livré

- Les contrôles d'action du workspace (navigation, commandes globales, boutons métier et raccourcis d'en-tête) ont une hauteur cible minimale de 44 px sur mobile.
- Les champs texte et listes déroulantes ont une hauteur minimale de 44 px ; les zones de texte disposent d'une hauteur minimale de 104 px.
- Les liens inline de contenu ne sont pas artificiellement agrandis : la règle vise les contrôles et éléments de navigation, pas tous les liens éditoriaux.
- Les contrôles concernés ont une marge de défilement pour éviter qu'ils soient collés au bord du viewport lorsqu'ils reçoivent le focus.
- Les règles ne s'appliquent qu'à la plage mobile (max-width: 680px) ; la densité desktop reste inchangée.
- Un test de contrat CSS protège les sélecteurs, dimensions minimales et règles de focus-scroll.

## Références de conception

- WCAG 2.2 SC 2.5.8 définit 24 × 24 CSS px comme minimum AA avec exceptions de spacing ; 44 × 44 px correspond à l'objectif renforcé SC 2.5.5 AAA : https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- WCAG 2.2 SC 2.4.7 exige un indicateur de focus visible pour les interactions clavier : https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html
- Les modèles de tableaux de bord open source consultés servent de références de patterns, pas de dépendances importées. L'architecture et les contrôles d'accès PACTORA sont conservés.

## Fichiers

- `src/app/workspace-brand-final.css`
- `src/app/app/workspace-layout-styles.test.ts`

## Commits

- `81f2a9e361f152d0af9f7e5d3583380faf17a7cd` — règles de confort tactile mobile
- `062cd8870b0ab9a09aae1049bf36a07030516fc9` — test de non-régression

## Validation et limites

- Le test a été ajouté au dépôt mais son exécution locale n'a pas été réalisée dans cet environnement.
- La validation CI et la recette visuelle sur appareils mobiles restent nécessaires.
- Les règles de taille cible améliorent la surface d'activation mais ne prouvent pas à elles seules la conformité WCAG complète de chaque écran.
