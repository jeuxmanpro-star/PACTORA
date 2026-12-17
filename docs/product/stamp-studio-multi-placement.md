# Stamp Studio — compositions PDF multi-cachets

Stamp Studio permet de composer un lot de 1 à 30 cachets graphiques sur un PDF, en répartissant les placements sur plusieurs pages. Chaque placement possède son propre cachet, sa page, sa position normalisée depuis le coin supérieur gauche, ses dimensions et sa rotation.

## Atelier de placement

- Ajout, sélection, duplication et retrait d'un placement.
- Plusieurs cachets sur une page et placements sur des pages différentes.
- Déplacement souris/tactile et déplacement clavier.
- Réglages numériques X, Y, largeur, hauteur, page et rotation.
- Verrouillage optionnel des proportions lors du redimensionnement.
- Historique Annuler / Rétablir.
- Aperçu limité à la page courante ; la liste conserve tous les placements du document.

## Traitement et sécurité

Le navigateur transmet uniquement les références de cachets et leurs paramètres géométriques. Le serveur vérifie le rôle de l'acteur, le document actif, la dernière version PDF, l'empreinte SHA-256 du PDF source et l'appartenance de chaque cachet à la même organisation. Seuls les cachets PNG actifs sont admis.

Le moteur charge le PDF une seule fois, valide chaque page et chaque rectangle, intègre chaque image PNG une seule fois par empreinte et dessine les placements demandés. La rotation du cachet est appliquée au rendu PDF, après calcul d'une boîte qui respecte les dimensions prévues. Le résultat est enregistré comme une nouvelle version immuable avec sa propre empreinte SHA-256. La source n'est jamais écrasée.

Le lot est borné à 30 placements ; le PDF source et le PDF final sont limités à 50 Mo et chaque cachet à 5 Mo. Une erreur de validation ou de rendu ne doit pas produire une version partielle.

## Portée juridique

Un cachet graphique apposé par Stamp Studio reste un élément visuel. Il ne constitue ni une signature électronique, ni une preuve d'identité, ni une certification institutionnelle ou juridique.
