# PACTORA — fiabilisation du périmètre analytique

Date : 30 décembre 2026  
Branche : `main`

## Bloc intégré

Le graphique « Répartition des opérations » ne calcule plus ses catégories à partir du seul aperçu des six documents et six dépenses récents.

- Une fonction serveur dédiée agrège les catégories sur l'ensemble des documents et dépenses éligibles déjà chargés pour les douze mois affichés.
- Les libellés vides sont regroupés dans des catégories explicites.
- Les espaces superflus et séparateurs `_` sont normalisés pour éviter les doublons artificiels.
- Le graphique conserve les onze catégories les plus représentatives et regroupe le reste dans « Autres catégories » ; aucune catégorie n'est silencieusement perdue dans le total.
- Le composant client reçoit cette agrégation compacte, tandis que les listes de documents et dépenses restent limitées aux six éléments récents.

## Tests ajoutés

`src/lib/analytics-operation-mix.test.ts` couvre l'agrégation croisée, les catégories manquantes, la normalisation, la limite d'affichage et la conservation du total dans le groupe « Autres catégories ».

## Recherche et choix technique

La suite existante de graphiques PACTORA couvre déjà plusieurs représentations (treemap, waterfall, heatmap, courbes, barres, anneau et chronologie). Recharts est une alternative React open source sous licence MIT, mais le projet possède déjà une suite SVG intégrée et testée : cette correction réutilise l'existant au lieu d'ajouter une dépendance et du poids de bundle sans besoin démontré.

Références :
- https://recharts.github.io/en-US/
- https://github.com/recharts/recharts

## Validation

Les commits sont poussés directement sur `main`. L'exécution des tests et le build doivent être confirmés par les contrôles CI associés au SHA final ; un push ne constitue pas à lui seul une validation.
