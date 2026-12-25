# PACTORA — identité visuelle et système d'interface

## Positionnement visuel

PACTORA privilégie une base neutre claire ou anthracite et des accents de marque violets et bleus. Les visuels de référence fournis montrent un monogramme orbital violet/bleu sur fond blanc ou nuit. Le dépôt contient actuellement un monogramme SVG dessiné dans `src/app/pactora-mark.tsx` (dégradé `#B45BDB`, `#5539C8`, `#15213F`) ; ce n'est pas un fichier vectoriel officiel validé. Il reste à obtenir un master de marque exploitable et approuvé avant de considérer la reproduction comme définitive.

## Palette d'interface

| Usage | Clair | Sombre |
|---|---|---|
| Fond neutre | `#F8F9FC` | `#12141A` |
| Surface de lecture | `#FFFFFF` | `#1D2029` |
| Texte principal | `#141827` | `#F4F5FA` |
| Accent violet | `#5932CE` | `#C0ADFF` |

Le bleu et le violet servent de repères et d'accents, sans envahir les surfaces métier. Les couleurs sémantiques conservent leur signification. Le cyan vif et les dégradés dominants sont exclus.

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

Le mode clair utilise des blancs neutres. Le mode sombre utilise des surfaces graphite. Les deux thèmes conservent les mêmes contrastes fonctionnels et la même hiérarchie.

## Architecture de marque

Le monogramme P est un SVG autonome, utilisable dans l'en-tête, l'écran de connexion et comme favicon après déclinaison. Le wordmark reste en texte HTML afin de préserver l'accessibilité et la netteté.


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
