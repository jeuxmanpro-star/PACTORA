# Automatic Trust Recalculation

Le Trust Engine recalcule désormais et enregistre un nouvel instantané immuable après :
- création ou modification du profil institutionnel ;
- dépôt d'une pièce, ajout d'une nouvelle version (qui modifie le document courant) ou décision de revue ;
- réception d'un événement fournisseur authentifié.

Le recalcul utilise la fonction centrale d'évaluation et produit le digest SHA-256 ainsi qu'un événement de transition. Les changements dans les tables d'évaluation elles-mêmes ne déclenchent pas de recalcul.

Les workflows opérateur exécutés avec le rôle service_role peuvent provoquer le recalcul sans identité utilisateur de session ; les actions interactives restent réservées aux administrateurs actifs de l'organisation. Les événements fournisseur restent append-only.

La console opérateur affiche le dernier état calculé, la complétude, les compteurs de pièces, le statut fournisseur et le digest connu. La file de pièces reste limitée aux 100 premiers dossiers ; la pagination est un chantier séparé.

Le téléphone est facultatif dans le profil existant et est donc compté comme complet lorsqu'il est absent. Le site Web reste également facultatif. Les règles de complétude restent génériques et ne sont pas des obligations légales locales.
