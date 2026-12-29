# PACTORA — agenda unifié des engagements contractuels

Date : 29 décembre 2026  
Branche : `main`

## Bloc livré

L'agenda organisationnel regroupe maintenant trois catégories d'échéances :
- tâches avec une date limite ;
- factures client avec une date d'échéance ;
- obligations de contrats actifs, notamment livrables, paiements, jalons, conformité et renouvellements.

Chaque obligation apparaît sur sa date contractuelle, avec le numéro du contrat et un lien direct vers son dossier. Les engagements déjà réalisés, levés ou annulés ne sont pas présentés comme des tâches en attente. Les contrats brouillons, terminés, résiliés ou archivés ne sont pas inclus.

## Autorisations et périmètre

- Les obligations contractuelles sont chargées uniquement pour les rôles organisationnels owner, admin et manager, conformément au modèle d'accès manager-only du domaine Contrats.
- Les autres rôles conservent leur agenda de tâches et de factures sans requête vers les tables contractuelles protégées.
- Les lectures restent filtrées par l'identifiant de l'organisation ; les policies RLS existantes restent l'autorité d'accès.
- Les requêtes sont bornées : 500 obligations et 500 contrats actifs maximum dans cette vue.

## Qualité

La transformation des obligations en événements est isolée dans `src/lib/agenda.ts`. Les tests couvrent :
- les obligations ouvertes et en cours ;
- l'exclusion des contrats non actifs ;
- l'exclusion des obligations terminales ou sans date ;
- le lien vers le dossier contractuel ;
- le rejet des dates civiles impossibles.

Le contrôle TypeScript et les suites unitaires doivent être confirmés sur un SHA CI stable. Aucun résultat vert n'est annoncé avant la fin du workflow correspondant.

## Limites restantes

L'agenda n'est pas encore un calendrier collaboratif complet : les rendez-vous libres, les événements récurrents, les invitations externes et les synchronisations Google/Outlook ne sont pas inclus dans cette livraison. Les échéances de contrats sont visibles, mais la création et la modification des obligations restent dans le module Contrats.
