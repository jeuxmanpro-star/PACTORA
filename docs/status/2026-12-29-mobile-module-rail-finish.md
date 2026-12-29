# PACTORA — finition responsive du rail de modules

Date : 29 décembre 2026  
Branche : `main`

## Livré

- Le rail de raccourcis du dashboard passe en une colonne sous 400 px au lieu de comprimer huit accès dans deux colonnes étroites.
- Les libellés principaux passent à 12 px et les descriptions à 10 px sur ces petits écrans ; les descriptions peuvent revenir à la ligne au lieu d'être tronquées.
- Les liens conservent une hauteur minimale de 58 px dans ce mode compact, avec focus clavier visible, prise en charge des couleurs forcées et respect de la réduction des animations.
- Entre 401 et 560 px, les textes ont également été légèrement agrandis sans changer la grille à deux colonnes.

## Recherche et critères

Le choix suit la recommandation WCAG 2.2 sur la taille minimale des cibles pointeur (24 × 24 CSS px au minimum, sous conditions) et privilégie ici des liens de 58 px de haut pour une utilisation tactile plus confortable :
- W3C WAI — Understanding Success Criterion 2.5.8, Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum
- W3C — WCAG 2.2: https://www.w3.org/TR/WCAG22/

Le changement reste ciblé sur le rail de raccourcis ; il ne transforme pas les surfaces de données en éléments translucides et conserve la palette officielle PACTORA.

## Validation et limites

- Test de contrat ajouté dans `src/app/app/workspace-module-rail-mobile.test.ts`.
- La CI doit confirmer le résultat sur le SHA livré.
- Une vérification navigateur réelle à 320 px, 375 px, 401 px, 560 px et tablette reste nécessaire ; le test de contrat ne remplace pas cette recette visuelle.
