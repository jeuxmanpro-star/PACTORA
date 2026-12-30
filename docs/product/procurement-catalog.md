# Catalogue d'approvisionnement
Le catalogue interne distingue une référence produit/service des offres commerciales de chaque fournisseur.
Les références ont un code unique par organisation, une désignation, une catégorie et une unité. Les offres conservent le code fournisseur, l'unité tarifée, la devise, le prix, le minimum de commande, le délai et la période de validité.
Chaque création ou modification de prix génère un événement append-only dans supplier_item_price_history. RLS cloisonne les données par organisation et les écritures sont réservées aux rôles éditeurs.
Les prix sont comparables uniquement à devise et unité identiques ; aucune conversion FX ni conversion d'unités n'est appliquée.
