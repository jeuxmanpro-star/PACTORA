# PACTORA — navigation clavier et palette de commandes

Date : 29 décembre 2026

## Bloc livré sur `main`

La palette de commandes conserve désormais toujours l'option active dans la zone visible lorsque l'utilisateur parcourt une longue liste avec les flèches du clavier.

- Référence dédiée sur l'option active.
- Défilement minimal avec `scrollIntoView({ block: "nearest" })`, sans déplacer inutilement toute la liste.
- L'option active reste liée au combobox via `aria-activedescendant` et `aria-selected`.
- Le confinement du focus dans la boîte de dialogue, la restauration du focus à la fermeture et le verrouillage/restauration du défilement de page sont conservés.

## Recherche et principe retenu

Le modèle suit les pratiques WAI-ARIA pour les combobox/listbox : l'élément actif est exposé au lecteur d'écran, tandis que le clavier permet de parcourir les résultats. Le défilement automatique sur l'option active évite de laisser le focus logique hors de la zone visible.

Référence : https://www.w3.org/WAI/ARIA/apg/patterns/combobox/

## Vérification

Un test de contrat couvre la visibilité de l'option active, sa synchronisation ARIA et les garanties de focus de la boîte de dialogue. La réussite CI doit être confirmée sur le commit final ; l'ajout du test ne vaut pas preuve d'exécution réussie.
