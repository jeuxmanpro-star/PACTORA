# PACTORA — identité visuelle et système d'interface

## Positionnement visuel

PACTORA utilise le monogramme vectoriel officiel conservé dans `public/brand/symbols/pactora-symbol.svg`. Ce fichier est la source de référence du symbole affiché dans l'application. Les déclinaisons favicon, icône PWA et icône iOS doivent conserver sa silhouette et respecter la palette d'interface ci-dessous.

## Palette d'interface

| Usage | Valeur |
|---|---|
| Graphite / encre | `#111B38` |
| Violet de marque | `#4722D9` |
| Bleu de marque | `#174FDC` |
| Surface claire | `#FFFFFF` |
| Surface sombre | `#111318` |

Le violet et le bleu sont des accents de navigation, de focus, d'action et de visualisation. Les surfaces métier restent neutres et lisibles. Le cyan néon, le rouge comme couleur de marque et les fonds violet/bleu dominants sont exclus. Les couleurs sémantiques (succès, avertissement, erreur) restent distinctes des accents de marque.

## Typographie et densité

- Titres et repères : Manrope, graisse 600–800.
- Interface et données : DM Sans, graisse 400–600.
- Chiffres financiers : chiffres tabulaires, alignement à droite.
- Les tableaux et documents utilisent des surfaces opaques pour préserver la lisibilité.

## Langage Liquid Glass

Le verre est réservé aux couches flottantes : navigation contextuelle, menus, popovers, dialogs, recherche et commandes rapides. Les cartes métier, formulaires, lignes de facture et tableaux restent principalement opaques.

Principes :
1. Transparence modérée, contraste texte/fond vérifié.
2. Bordure claire et ombre diffuse plutôt qu'un halo coloré.
3. Profondeur et réfraction discrètes, sans animation permanente.
4. Mouvement court, piloté par interaction, jamais nécessaire pour comprendre l'état.
5. Respect de `prefers-reduced-motion` et repli sans backdrop-filter/WebGL.
6. Pas de faux contrôle : chaque élément interactif doit avoir une action réelle.

## Modes clair et sombre

Le mode clair utilise des surfaces blanches et minérales. Le mode sombre utilise des surfaces graphite/anthracite. Les deux thèmes conservent la même hiérarchie, des contrastes fonctionnels équivalents et les accents violet/bleu sans inversion agressive.

## Architecture de marque

Le monogramme P est un SVG autonome, utilisé par `PactoraMark` dans l'en-tête, les écrans de chargement et l'espace de travail. Les icônes de navigateur et les déclinaisons PWA reprennent la même silhouette. Le wordmark reste en texte HTML afin de préserver l'accessibilité et la netteté.

## Graphiques et visualisation des données

Les visualisations PACTORA doivent être des instruments de lecture, jamais des décorations.

- Chaque graphique doit être alimenté par des données réelles et identifiables (période, source, unité, périmètre). Aucun jeu de données fictif dans les espaces opérationnels.
- Les séries temporelles privilégient une ligne fine, des repères discrets et des points de mesure précis. Les surfaces et gradients restent secondaires.
- Les montants utilisent les règles de devise du document source ; les volumes affichent explicitement leur unité.
- Les états sans données sont conçus comme des invitations à démarrer, sans courbe artificielle ni chiffres de démonstration.
- Les graphiques doivent rester lisibles sur mobile, en thème clair et sombre, et proposer une description accessible aux lecteurs d’écran.
- Les couleurs ne sont jamais le seul moyen de distinguer les séries ou les états.

## Iconographie PACTORA

- Les icônes de navigation sont des tracés SVG propriétaires, construits sur une grille 24 × 24, avec une épaisseur cohérente et des extrémités arrondies.
- Les icônes sont monochromes et héritent de la couleur du contexte ; aucune mosaïque d'emojis ou de glyphes Unicode comme substitut d'icônes métier.
- Les pictogrammes métier doivent être conçus par famille (documents, tiers, trésorerie, contrats, signatures, automatisations) et conserver une géométrie commune.
- Toute icône interactive possède un libellé accessible, un état de focus visible et une zone d'action adaptée au tactile.
- Les symboles propriétaires complètent le monogramme P sans le concurrencer.

## Composants et états

Les composants métier partagent des règles d'espacement, de rayon, de densité, de focus et de feedback. Les formulaires distinguent validation locale, erreur serveur, succès confirmé et état de chargement. Les menus flottants et dialogues utilisent le verre contextuel ; les tableaux, montants et formulaires restent opaques pour préserver la précision.
