# Rappels automatiques des tâches d’organisation

## Comportement

Le centre de tâches crée des notifications internes pour le membre actuellement responsable :

- **Échéance proche** : une notification lorsqu’une tâche entre dans les 24 heures précédant son échéance.
- **Création à court terme** : si une tâche est créée avec une échéance dans les 24 heures, le responsable est notifié immédiatement par le déclencheur SQL.
- **Retard** : une notification répétée au maximum une fois par jour calendaire dans le fuseau de la tâche tant que la tâche reste ouverte, en cours ou bloquée.
- Les tâches terminées ou annulées ne déclenchent aucun rappel.
- Après réattribution, les rappels planifiés suivants sont dirigés vers le responsable actuel, sous réserve de son adhésion active.
- Les notifications restent dans le centre PACTORA. Aucun e-mail, SMS ou WhatsApp n’est annoncé ou envoyé par ce mécanisme.

## Exécution et idempotence

Vercel appelle `/api/cron/task-reminders` une fois par jour. Ce rythme reste compatible avec le plan Hobby. Les tâches créées avec une échéance à moins de 24 heures sont notifiées immédiatement, ce qui évite de dépendre d’un passage horaire.

La route exige `CRON_SECRET`, compare le bearer token en temps constant et utilise `SUPABASE_SERVICE_ROLE_KEY` uniquement côté serveur.

La fonction SQL `process_organization_task_reminders` est exécutable uniquement par `service_role`. Elle vérifie que le responsable est encore membre actif, travaille par lots bornés et utilise une clé de déduplication par tâche/échéance ou par tâche/jour local. Les lots suivants ignorent les rappels déjà créés afin qu’une organisation volumineuse ne bloque pas les tâches suivantes.

## Limites

- La livraison est in-app uniquement ; aucune remise externe n’est simulée.
- Pour une tâche existante, le rappel d’échéance est déclenché au passage quotidien dans la fenêtre de 24 heures ; la précision dépend donc de l’heure d’exécution du cron.
- Le traitement est opportuniste : une panne de cron retarde les rappels planifiés, mais la fenêtre et les clés de déduplication évitent les doublons lors de la reprise.
