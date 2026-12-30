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


## Preuve d'apposition et traçabilité

Chaque application réussie est enregistrée dans `document_stamp_applications` au cours de la même transaction que l'enregistrement de la nouvelle version du PDF. Le registre conserve :

- l'organisation, le document, l'acteur et la date ;
- l'identifiant et l'empreinte SHA-256 de la version source ;
- l'identifiant et l'empreinte SHA-256 de la version produite ;
- pour chaque placement : l'identifiant et le nom figé du cachet, son empreinte SHA-256, la page, les coordonnées, les dimensions et la rotation.

Le RPC verrouille le document pendant la vérification de la dernière version, puis verrouille les cachets référencés pendant l'enregistrement. Deux traitements concurrents ne peuvent donc pas produire deux versions portant le même numéro ni valider une version source devenue obsolète.

Les preuves sont lisibles par les membres autorisés de l'organisation et immuables, y compris depuis une session SQL privilégiée. La page du document dans le coffre privé affiche l'historique des appositions et permet d'ouvrir les versions source et résultante.

Les nouveaux cachets enregistrent aussi une empreinte calculée côté serveur. Le serveur contrôle les signatures binaires PNG/JPEG/WebP à l'import et re-vérifie le PNG et son empreinte avant chaque apposition. Les anciens cachets sans empreinte sont pris en charge en calculant leur empreinte au moment de l'utilisation.

## Vérification à la demande des preuves

Depuis l'historique d'un document, un gestionnaire peut lancer un contrôle d'intégrité sans modifier le dossier. Le serveur télécharge les versions PDF source et produite depuis le stockage privé, recalcule leurs empreintes SHA-256, compare les octets aux empreintes enregistrées dans les versions et dans le registre d'apposition, puis contrôle la cohérence du relevé géométrique des placements.

Le résultat distingue l'intégrité du PDF source, du PDF produit, la cohérence des références de versions et la validité structurelle des placements. Un écart est signalé comme anomalie ; une indisponibilité de stockage interrompt le contrôle sans modifier les fichiers. Le contrôle est exécuté à la demande et son résultat affiché n'est pas présenté comme une certification institutionnelle ni comme une signature électronique.


## Registre chronologique des preuves

La page d'un document expose aux responsables une chronologie unifiée et limitée des versions, appositions de cachets, pièces contractuelles, pièces liées aux documents commerciaux et événements d'audit. La chronologie est une projection en lecture seule des registres existants : elle ne copie ni ne réécrit les preuves sources. Les opérations déjà représentées par une ligne de registre (téléversement de version, apposition et liaison commerciale) ne sont pas dupliquées depuis le journal d'audit. Le RPC contrôle l'appartenance à l'organisation, exige un rôle de gestion et limite la réponse à 200 événements au maximum.
