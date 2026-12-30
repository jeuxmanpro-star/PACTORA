# PACTORA — finition mobile du workspace

Date : 30 décembre 2026  
Branche : `main`

## Livré

- Ajout des marges de sécurité mobiles pour les écrans à encoche et les zones système : le haut de la barre latérale et le bas du contenu respectent désormais `safe-area-inset-top` et `safe-area-inset-bottom`.
- Renforcement du conteneur de navigation mobile : hauteur bornée, défilement vertical indépendant, inertie tactile, confinement du scroll et espace de défilement stable.
- Le changement est limité au workspace sous 680 px ; la géométrie desktop n'est pas modifiée.
- Ajout d'un test de contrat CSS qui protège les deux safe areas et les propriétés de confinement du menu.

## Recherche et décisions

- MDN documente les variables `safe-area-inset-*` pour préserver les contenus des zones non rectangulaires et des éléments système : https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/env
- WCAG 2.2 rappelle l'importance d'un focus clavier visible : https://www.w3.org/WAI/WCAG22/Understanding/focus-visible
- La navigation existante est conservée ; aucune nouvelle dépendance ni refonte de framework n'est introduite.

## Fichiers

- `src/app/workspace-brand-final.css`
- `src/app/app/workspace-layout-styles.test.ts`

## Validation

- Commit CSS : `86650cf7353acb3f211a24f225885fad65dea932`
- Commit test : `f759d360ebf921e1392e6511c5f10fe2c98b8350`
- Le run GitHub Actions CI associé au commit de test (`52749543700`) était encore en attente au moment du relevé.
- Le statut Vercel signale une limite de création/build de déploiements. Aucun déploiement n'a été déclenché.
- Le test ajouté est un test de contrat de styles ; il ne remplace pas une vérification visuelle sur appareil iOS/Android réel.

## Suite nécessaire

1. Exécuter le test ciblé et le jeu complet dès que le runner CI est disponible.
2. Effectuer une recette visuelle sur vrais viewports mobiles, avec thèmes clair/sombre et clavier ouvert.
3. Continuer la consolidation des formulaires, tableaux denses et états vides/erreurs dans les modules.
