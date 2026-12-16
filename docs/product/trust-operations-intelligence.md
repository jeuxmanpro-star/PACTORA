# Trust Operations Intelligence

La console opérateur transforme la file de pièces institutionnelles en une file de travail priorisée, sans modifier les règles de décision du Trust Engine.

## Priorisation opérationnelle
- Pièces dont la date d'expiration est dépassée : priorité immédiate.
- Pièces refusées ou nécessitant un remplacement : action requise.
- Pièces acceptées qui expirent dans les 30 jours : alerte d'échéance.
- Nouvelles pièces et examens en cours : traitement opérateur.
- Les autres dossiers restent dans le suivi normal.

Ces priorités sont des règles de tri opérationnelles. Elles ne constituent ni un score de risque, ni une décision juridique ou réglementaire, et ne changent aucun statut.

## Console
- Recherche par organisation, dénomination légale, titre et catégorie de pièce.
- Filtres par statut de pièce et niveau de priorité.
- Compteurs des urgences, dossiers à traiter, expirations dépassées et échéances à 30 jours.
- Affichage du dernier instantané Trust Engine, de sa date, de son digest et signalement d'un instantané âgé de plus de 24 heures.
- Historique des décisions de pièces, transitions Trust Engine et événements fournisseur.
- Accès à la version courante privée et aux transitions de revue déjà autorisées.

## Temporalité et limites
Les alertes d'expiration sont calculées lors du chargement de la console. Le processeur quotidien des pièces échues est décrit dans `institutional-evidence-expiry.md` ; il effectue les transitions d'état et déclenche le recalcul Trust Engine existant. Le signalement d'un instantané ancien ne le recalcule pas.

La file charge au maximum 100 pièces dans ce lot ; les filtres opèrent sur ce lot. La pagination serveur et le chargement global multi-lots restent à construire. La console ne crée aucun reviewer, n'élargit aucun privilège et ne contourne pas le RPC de revue service_role.
