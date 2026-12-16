# Rappels automatiques des tâches d’organisation

## Comportement

Le centre de tâches crée des notifications internes pour le membre actuellement responsable :

- **Échéance proche** : une notification lorsque l’échéance entre dans une fenêtre de 24 heures.
- **Retard** : une notification par jour calendaire local de l’organisation tant que la tâche reste ouverte, en cours ou bloquée.
- Les tâches terminées ou annulées ne déclenchent aucun rappel.
- Une réattribution dirige les rappels suivants vers le nouveau responsable actif ; l’ancien responsable ne reçoit pas les prochains rappels.
- Les notifications restent dans le centre PACTORA. Aucun e-mail, SMS ou WhatsApp n’est annoncé ou envoyé par ce mécanisme.

## Exécution et idempotence

Vercel appelle `/api/cron/task-reminders` toutes les heures. La route exige `CRON_SECRET`, compare le bearer token en temps constant et utilise `SUPABASE_SERVICE_ROLE_KEY` uniquement côté serveur.

La fonction SQL `process_organization_task_reminders` est exécutable uniquement par `service_role`. Elle vérifie que le responsable est encore membre actif, travaille par lots bornés et utilise une clé de déduplication par tâche/échéance ou par tâche/jour local. Les lots suivants ignorent les rappels déjà créés afin qu'une organisation volumineuse ne bloque pas les tâches suivantes.

## Limites

- La livraison est in-app uniquement ; aucune remise externe n'est simulée.
- Le rappel d'échéance est déclenché dans la fenêtre des 24 heures et peut donc arriver à l'heure de l'exécution horaire, pas nécessairement exactement 24 heures avant.
- Le traitement est opportuniste : une panne de cron retarde les notifications, mais la fenêtre et les clés de déduplication évitent les doublons lors de la reprise.
