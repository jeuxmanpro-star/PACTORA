# Dossier fournisseur et qualification du panel

PACTORA enrichit les contacts fournisseurs sans dupliquer le carnet CRM.

## Données du dossier
- Catégorie / secteur d'activité
- Site web et interlocuteur principal
- Conditions de paiement et devise préférée
- Zones de livraison
- Certifications et agréments déclarés
- Notes internes à l'organisation

## Qualification
Chaque dossier possède un statut : en attente, approuvé ou suspendu. La modification du statut est réservée aux responsables de l'organisation. Les modifications sont inscrites dans le journal d'audit. Les profils sont cloisonnés par organisation via RLS.

Les coordonnées et informations légales de base restent dans `business_contacts`; le profil contient uniquement les données propres à la relation d'approvisionnement. Les fichiers justificatifs ne sont pas stockés dans des champs texte : ils doivent passer par le coffre documentaire privé et ses contrôles d'accès.
