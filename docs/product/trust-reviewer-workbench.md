# Trust Reviewer Workbench

## Attribution contrôlée
Un reviewer de plateforme déjà provisionné et actif peut prendre en charge une pièce institutionnelle actionnable (uploaded, under_review ou replacement_requested). L'attribution est exclusive : une contrainte d'index unique interdit deux affectations actives pour un même document. La prise en charge est idempotente pour le reviewer déjà affecté.

Un reviewer peut libérer uniquement ses propres dossiers. Il n'existe pas de réattribution arbitraire ni de création de reviewer depuis la console. Le provisionnement reste hors bande et réservé aux opérations de confiance.

## SLA opérationnel
Chaque prise en charge crée une échéance à 48 heures. Le délai est un objectif opérationnel de traitement, pas une obligation légale ni une garantie de réponse. Les dossiers dépassant leur échéance restent visibles comme en retard ; aucun ordonnanceur ou notification n'est créé par cette migration.

## Historique et clôture
Les événements claimed, released et completed sont append-only. Ils sont également inscrits dans audit_logs. Une décision finale de revue (acceptée, refusée, remplacement demandé ou expirée) clôture automatiquement l'affectation active et enregistre l'événement completed dans la même transaction.

Les RPC sont SECURITY DEFINER et exécutables uniquement par service_role. Les actions serveur vérifient la session et l'existence d'un reviewer actif avant d'appeler ces RPC. Les tables ne donnent aucun accès direct à anon/authenticated.

## Limites
Pas de réattribution par superviseur, pas de gestion UI des reviewers, pas de notifications, pas de tâche planifiée, pas de migration appliquée ni de tests exécutés ici.
