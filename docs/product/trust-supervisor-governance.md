# Trust Supervisor Governance

## Habilitation
La table `platform_verification_supervisors` accorde un rôle de supervision distinct du statut reviewer. Elle n'est pas auto-inscriptible : aucun droit n'est accordé à anon/authenticated ; seul `service_role` peut provisionner ou révoquer une habilitation. Le compte doit déjà être un reviewer actif.

## Réattribution contrôlée
Un superviseur actif peut réattribuer un dossier possédant une affectation active vers un reviewer actif différent. L'action exige une justification de 12 à 800 caractères. La fonction SQL verrouille le document et l'affectation, valide les deux identités, clôt l'ancienne affectation en statut released et crée la nouvelle affectation avec une échéance de 48 heures.

Deux événements append-only sont ajoutés au journal d'affectation (sortie/entrée), ainsi qu'un audit log qui contient l'identité du superviseur, les reviewers source/cible et la justification. L'opération est atomique.

## Limites assumées
- Le provisionnement initial/révocation du superviseur reste une opération privilégiée hors interface.
- La réattribution ne permet pas de changer l'état du document ni de prendre une décision de revue.
- Le modèle d'affectation conserve les anciennes affectations ; il ne supprime aucun historique.
- Aucun workflow d'approbation à deux personnes ni notification externe n'est activé.
- Cette migration n'a pas été appliquée à une base.
