# Trust Scale & Operations

## Pagination de la file
La console charge maintenant 25 dossiers par page avec un total exact fourni par PostgREST. Le statut est filtré avant la pagination ; les versions, événements, profils et affectations ne sont chargés que pour les identifiants de la page courante. L'ordre est stable sur `created_at, id` et un index dédié le soutient.

La recherche textuelle, la priorité et le filtre « mes dossiers » restent des raffinements locaux sur la page chargée ; ils ne prétendent pas représenter un filtrage exhaustif de toute la file. L'interface le précise. Une prochaine évolution devra déplacer ces filtres multi-tables vers une RPC de recherche paginée avant de les présenter comme globaux.

## Contrat opérationnel
- 25 dossiers par page, pagination par offset.
- Filtre de statut appliqué côté base avant `range`.
- Chargement des relations limité aux documents de la page.
- Ordre déterministe avec clé secondaire `id`.
- Aucun changement des droits reviewer ni des transitions de décision.

## Limites
La supervision hiérarchique et la réattribution ne sont pas activées : le modèle ne contient pas encore de rôle superviseur provisionné ni de politique d'autorité. Aucun reviewer ne peut réattribuer le dossier d'un collègue. Les escalades restent déclenchées manuellement jusqu'à la mise en place d'un ordonnanceur sécurisé.
