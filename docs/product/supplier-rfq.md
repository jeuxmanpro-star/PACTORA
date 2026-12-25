# Portail fournisseur — collaboration et négociation

## Espace de collaboration
Chaque consultation dispose d'un fil privé distinct par fournisseur. Les messages de l'acheteur et du fournisseur sont conservés dans l'historique horodaté. Les autres fournisseurs ne peuvent pas lire ce fil. Les actions acheteur passent par des RPC contrôlées par le rôle de gestion de l'organisation.

## Pièces jointes
Les fournisseurs peuvent transmettre des PDF, images, documents DOCX et feuilles XLSX jusqu'à 20 Mio par fichier. Le dépôt utilise un ticket à durée courte lié à une invitation active ; le chemin d'objet est aléatoire et ne contient pas le jeton d'invitation. Le bucket reste privé. Un objet ne devient visible à l'organisation qu'après finalisation et enregistrement de ses métadonnées. Les membres de l'organisation téléchargent via une URL signée à durée très courte.

## Négociation des offres
Après une première offre, le fournisseur peut soumettre des révisions successives. Chaque révision conserve le numéro, les lignes tarifées, taxes, délais, validité, notes et total calculé côté serveur. Une seule révision est en attente à la fois ; l'arrivée d'une nouvelle remplace l'ancienne révision en attente. L'acheteur peut accepter une révision : le bon de commande brouillon est alors créé avec les prix de cette version, l'offre initiale est liée à la sélection et les autres offres sont refusées. L'approbation normale du bon de commande reste obligatoire.

## Accès et limites
- Le lien reste actif après la première soumission afin de permettre les clarifications et révisions ; il demeure révocable et expire à la date définie.
- Les liens sont des accès porteurs : toute personne en possession du lien peut répondre. Transmettre uniquement au fournisseur concerné.
- Le dépôt de pièces jointes est actuellement limité à 20 Mio et aux formats autorisés.
- L'envoi automatique d'e-mails/SMS et les notifications push ne sont pas encore configurés.
- La négociation est asynchrone par messages et révisions ; il n'y a pas encore de présence en ligne ni d'indicateur de frappe.


Les lignes de consultation peuvent être liées à une référence active du catalogue PACTORA. La référence et l'unité sont conservées dans la ligne RFQ, puis recopiées dans les lignes du bon de commande créé lors de l'attribution. Les lignes libres restent possibles.
