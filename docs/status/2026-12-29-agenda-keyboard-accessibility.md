# PACTORA — agenda : navigation clavier et structure accessible

Date : 29 décembre 2026  
Branche : `main`

## Bloc livré

Le calendrier organisationnel a été renforcé sans ajouter de dépendance :

- Navigation au clavier avec les flèches gauche/droite (jour précédent/suivant), haut/bas (semaine précédente/suivante), Home (lundi) et End (dimanche).
- Le focus suit le jour sélectionné et bascule automatiquement vers le mois adjacent lorsque la navigation traverse une limite de mois ou d'année.
- Un seul jour du calendrier est dans l'ordre de tabulation à la fois (roving tabindex).
- La grille expose des lignes, des en-têtes de colonnes et des cellules, avec `aria-selected` et `aria-current="date"`.
- Les boutons de navigation mensuelle atteignent une cible minimale de 44 px ; les cellules conservent une hauteur tactile confortable sur mobile.
- Les dates civiles restent calculées indépendamment des instants UTC afin d'éviter les changements de jour non souhaités.

## Tests ajoutés

- Déplacements entre mois et années.
- Navigation par semaine.
- Début et fin de semaine selon un calendrier lundi-dimanche.
- Touches non prises en charge ignorées.
- Rejet des dates civiles impossibles.

## Références

- WAI-ARIA Authoring Practices — Grid Pattern : https://www.w3.org/WAI/ARIA/apg/patterns/grid/
- WCAG 2.2 — Target Size (Minimum) : https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html

La cible de 44 px est un choix de confort tactile ; le critère WCAG 2.2 AA de taille minimale est de 24 × 24 CSS px avec exceptions.

## Limites

- La vue demeure un agenda des échéances de tâches et de factures. Les événements libres, les récurrences, les invitations et les synchronisations externes ne sont pas ajoutés dans ce bloc.
- La validation automatisée doit être lue sur le workflow du SHA courant ; une CI en cours ou annulée n'est pas une validation complète.
