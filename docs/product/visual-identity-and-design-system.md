# PACTORA — identité visuelle et système d'interface

## Positionnement visuel

PACTORA adopte une esthétique « atelier numérique » : rigueur éditoriale, matières minérales, précision typographique et surfaces de verre contextuelles. L'interface doit évoquer un outil de travail fiable, pas une démonstration d'effets.

## Palette

| Token | Valeur | Usage |
|---|---|---|
| Ink | `#20211F` | Texte principal, navigation sombre |
| Paper | `#F6F4EF` | Fond clair |
| Surface | `#FFFEFC` | Cartes et documents |
| Stone | `#E7E3DA` | Bordures et séparateurs |
| Sage | `#758579` | États positifs et repères secondaires |
| Clay | `#A66E58` | Accent d'action sobre |
| Aubergine | `#5539C8` | Accent de marque, usage parcimonieux |
| Night | `#17191D` | Mode sombre |

Le cyan saturé, le violet dominant et les dégradés décoratifs ne font pas partie de la palette d'interface. Le violet du symbole PACTORA reste un accent de marque.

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

Le mode clair utilise Paper/Surface/Ink. Le mode sombre utilise Night et des surfaces graphite. Les deux thèmes conservent les mêmes contrastes fonctionnels et la même hiérarchie.

## Architecture de marque

Le monogramme P est un SVG autonome, utilisable dans l'en-tête, l'écran de connexion et comme favicon après déclinaison. Le wordmark reste en texte HTML afin de préserver l'accessibilité et la netteté.
