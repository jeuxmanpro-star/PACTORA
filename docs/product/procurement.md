# Achats et approvisionnement

## Périmètre

Le module Procurement gère le cycle d'engagement fournisseur avant la dépense : création d'un bon de commande, soumission, approbation indépendante, émission, réception partielle ou complète, puis rapprochement des factures fournisseur avec le registre des dépenses.

## Cycle de vie

1. Un membre actif crée un brouillon avec un fournisseur actif, une devise, des dates et 1 à 100 lignes.
2. Le créateur soumet le bon. Les conditions commerciales deviennent immuables.
3. Un responsable distinct approuve ou refuse implicitement la demande en ne l'approuvant pas ; l'approbation par le créateur est interdite.
4. Un responsable émet le bon approuvé.
5. Un responsable enregistre une ou plusieurs réceptions. Les quantités reçues sont cumulatives et ne peuvent pas dépasser les quantités commandées.
6. Le statut passe à `partially_received` ou `received` selon les quantités cumulées.
7. Une dépense fournisseur en brouillon peut être rapprochée du bon émis si le fournisseur et la devise correspondent, si elle n'est pas déjà liée et si le cumul des factures rapprochées ne dépasse pas le total du bon.

## Consultations multi-fournisseurs (RFQ)

- Un responsable crée une consultation commune pour 2 à 50 fournisseurs actifs, avec 1 à 100 lignes, une devise et une échéance.
- Les offres sont comparées sur le total TTC recalculé côté PostgreSQL, avec référence, délai, validité et observations.
- Une offre retenue crée un bon de commande brouillon ; elle ne contourne jamais le circuit d'approbation distinct.
- Les offres déposées par un fournisseur via le portail sont distinguées des offres saisies par un membre de l'organisation.

## Portail fournisseur RFQ

- Un responsable génère un lien privé distinct pour chaque fournisseur invité ; les liens sont valides de 1 à 30 jours et révocables.
- Le jeton de 256 bits n'est montré qu'à la création ; seule son empreinte SHA-256 est stockée.
- Le fournisseur peut déposer son devis sans compte Pactora. Le serveur valide chaque ligne et recalcule sous-total, taxes et total.
- Une offre complète est enregistrée une seule fois, sans faux auteur interne, puis apparaît dans le comparateur.
- Les liens sont copiés et transmis manuellement. L'envoi automatique par email, les pièces jointes et la négociation multi-tours restent hors périmètre.

## Contrôles financiers

- Montants stockés en unités monétaires mineures entières ; quantités à trois décimales.
- Sous-totaux et taxes calculés par PostgreSQL, jamais acceptés du navigateur.
- Numérotation séquentielle par organisation et année, protégée contre les collisions par la base.
- Les RPC verrouillent les lignes de commande avant les transitions et les réceptions.
- Les réceptions et leurs lignes sont append-only.
- Les lignes et commandes sont cloisonnées par organisation avec RLS.
- Les mutations passent par des RPC SECURITY DEFINER à `search_path` épinglé ; les droits directs d'écriture sur les tables sont révoqués.
- Les événements sont inscrits dans le journal d'audit organisationnel.

## Limites de cette tranche

- La transmission des liens fournisseurs reste manuelle ; aucun email automatique n'est envoyé.
- Pas encore de pièces jointes aux offres, de négociation multi-tours ni de génération PDF du bon dans cette tranche.
- Pas de paiement automatique à la réception.
- Le rapprochement lie une dépense brouillon à un bon ; il ne marque pas automatiquement la dépense comme approuvée ou payée.
- Le registre affiche les 100 commandes les plus récentes et les 200 dépenses brouillon disponibles au rapprochement ; pagination et recherche avancée restent à traiter.
