# PACTORA — fiabilisation des échelles analytiques

Date : 30 décembre 2026  
Branche : `main`

## Problème corrigé

Dans le studio analytique, l'utilisateur peut isoler les ventes ou les charges depuis la légende. Les courbes et histogrammes continuaient toutefois à utiliser une échelle calculée sur les deux séries. Une série de faible amplitude pouvait donc sembler presque vide alors que l'autre était masquée. Le graphique empilé conservait aussi la hauteur de la série masquée.

## Changement livré

- Les domaines des courbes, aires et histogrammes sont maintenant recalculés à partir des seules séries visibles.
- Le graphique empilé adapte son total et la hauteur de ses segments au filtre actif.
- Le libellé du total empilé indique désormais explicitement qu'il s'agit du total affiché.
- Les deux séries gardent une échelle commune lorsqu'elles sont toutes les deux visibles, pour préserver une comparaison honnête.
- Un test de régression protège le comportement des filtres de série.

## Recherche et choix

Les recommandations USWDS pour les visualisations insistent sur la simplicité, les descriptions explicites et l'équivalence sous forme de tableau pour les graphiques. Les guides Turas/NHS recommandent aussi des échelles cohérentes, des libellés lisibles et de ne pas dépendre uniquement de la couleur.

- USWDS : https://designsystem.digital.gov/components/data-visualizations/
- Turas Design System : https://www.turasdesignsystem.nhs.scot/design/data-visualisation/accessible-data/
- Recharts (référence MIT étudiée) : https://github.com/recharts/recharts

Le projet conserve sa suite SVG maison déjà intégrée et testée. Ajouter Recharts maintenant aurait créé une seconde infrastructure de graphiques sans résoudre le défaut d'échelle identifié.

## Validation

Le test de régression a été ajouté dans `analytics-interaction-polish.test.ts`. Le résultat de la CI du SHA final doit être vérifié séparément ; la création du commit ne vaut pas preuve de test réussi.
