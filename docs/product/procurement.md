# Achats et approvisionnement

## Périmètre

Le module Procurement gère le cycle d'engagement fournisseur avant la dépense : création d'un bon de commande, soumission, approbation indépendante, émission, réception partielle ou complète, puis rapprochement des factures fournisseur avec le registre des dépenses.

## Cycle de vie

1. Un membre actif crée un brouillon avec un fournisseur actif, une devise, des dates et 1 à 100 lignes.
2. Le créateur soumet le bon. Les conditions commerciales deviennent immuables.
3. Un responsable distinct approuve ou rejette explicitement la demande ; le rejet exige un motif de 5 à 1 000 caractères et l'approbation/rejet par le créateur est interdit.
4. Un responsable émet le bon approuvé.
5. Un responsable enregistre une ou plusieurs réceptions. Les quantités reçues sont cumulatives et ne peuvent pas dépasser les quantités commandées.
6. Le statut passe à `partially_received` ou `received` selon les quantités cumulées.
7. Une commande rejetée devient terminale ; son motif, son auteur et sa date sont conservés pour audit. Le créateur peut repartir d'un nouveau brouillon corrigé.
8. Une dépense fournisseur en brouillon peut être rapprochée du bon émis si le fournisseur et la devise correspondent, si elle n'est pas déjà liée et si le cumul des factures rapprochées ne dépasse pas le total du bon.

## Contrôles financiers

- Montants stockés en unités monétaires mineures entières ; quantités à trois décimales.
- Sous-totaux et taxes calculés par PostgreSQL, jamais acceptés du navigateur.
- Numérotation séquentielle par organisation et année, protégée contre les collisions par la base.
- Les RPC verrouillent les lignes de commande avant les transitions et les réceptions.
- Les réceptions et leurs lignes sont append-only.
- Les lignes et commandes sont cloisonnées par organisation avec RLS.
- Les mutations passent par des RPC SECURITY DEFINER à `search_path` épinglé ; les droits directs d'écriture sur les tables sont révoqués.
- Les événements sont inscrits dans le journal d'audit organisationnel.

## Bon de commande imprimable\n\n- Chaque commande émise, partiellement réceptionnée ou réceptionnée dispose d'une fiche A4 dédiée, accessible uniquement aux membres actifs de l'organisation.\n- Le document reprend l'identité disponible de l'acheteur, le fournisseur, les dates, les lignes, les quantités, les prix, les taxes, le total et les notes.\n- L'export PDF utilise la fonction d'impression du navigateur (Imprimer / Enregistrer en PDF), sans dépendance PDF supplémentaire ni génération côté client de montants.\n- Les brouillons, commandes en attente, rejetées ou annulées ne disposent pas de document officiel imprimable.\n\n## Limites de cette tranche

- Pas encore de portail fournisseur avec réponse autonome aux consultations.
- Pas de paiement automatique à la réception.
- Le rapprochement lie une dépense brouillon à un bon ; il ne marque pas automatiquement la dépense comme approuvée ou payée.
- Le registre affiche les 100 commandes les plus récentes et les 200 dépenses brouillon disponibles au rapprochement ; pagination et recherche avancée restent à traiter.
