# PACTORA — durcissement des visualisations et retours de données

Date : 29 décembre 2026  
Branche : `main`

## Bloc intégré

La suite de visualisation `src/components/motion/chart-suite.tsx` a reçu un durcissement ciblé :

- Les graphiques waterfall, funnel, heatmap, treemap, Sankey, timeline et sparkline affichent un état vide explicite lorsque les données nécessaires sont absentes.
- Les dimensions des SVG et de l'anneau de progression sont bornées afin d'éviter des géométries nulles, négatives ou démesurées.
- Les lignes de grille waterfall utilisent la hauteur réellement bornée, et non la valeur d'entrée brute.
- Le funnel n'affiche plus un taux artificiel lorsque l'étape précédente est à zéro : le taux est indiqué comme non calculable.
- Le Sankey ignore les nœuds dont la colonne est invalide et les liens non positifs, non finis ou faisant référence à des nœuds inconnus.
- Les tests couvrent les états vides, les dimensions minimales, le calcul de conversion sans dénominateur et le filtrage des flux invalides.

## Finition des composants de mouvement

Dans `src/app/pactora-motion.css` :
- le shimmer des skeletons et les badges de statut ont des surfaces adaptées au thème sombre ;
- les retours toast succès/erreur conservent un contraste adapté en thème sombre ;
- les transitions de KPI ne forcent pas de déplacement en mode mouvement réduit.

## Recherche technique

Les conventions Next.js `loading.tsx` et les frontières Suspense sont le mécanisme recommandé pour présenter rapidement un fallback pendant le streaming. Les composants client volumineux ou rarement ouverts peuvent être différés avec `next/dynamic`, mais le chargement différé systématique de composants visibles ajoute des requêtes et peut dégrader l'expérience. La suite de performance doit donc mesurer le poids des bundles et la fréquence d'utilisation avant de découper les graphiques.

Références :
- https://nextjs.org/docs/app/getting-started/linking-and-navigating
- https://nextjs.org/docs/app/api-reference/file-conventions/loading
- https://nextjs.org/docs/app/guides/lazy-loading

## Validation et limites

Les tests de régression sont ajoutés à `src/components/motion/chart-suite.test.tsx`. Leur exécution complète dans GitHub Actions doit être confirmée sur le SHA courant. Les annulations précédentes correspondent aux commits intermédiaires remplacés par de nouveaux pushes ; elles ne constituent pas des validations réussies.

Aucune donnée de démonstration n'est introduite dans les graphiques métier. Les graphiques opérationnels doivent continuer à recevoir les données et périodes provenant des modules réels.
