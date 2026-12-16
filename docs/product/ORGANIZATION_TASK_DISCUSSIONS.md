# Discussions des tâches organisationnelles

Les tâches disposent d'un fil de discussion persistant pour conserver les précisions, réponses et mises à jour opérationnelles au même endroit que l'action à exécuter.

## Fonctionnement

- Le créateur, le responsable attribué et les responsables de l'organisation (owner, admin, manager) peuvent lire et commenter une tâche.
- Les commentaires sont limités à 2 000 caractères et sont conservés dans l'ordre chronologique.
- Les tâches annulées passent en lecture seule ; les tâches terminées restent consultables et peuvent encore recevoir une précision.
- Un nouveau commentaire crée un événement d'audit `task.comment_added`.
- Le créateur et le responsable reçoivent une notification in-app lorsqu'un autre participant commente.
- La discussion est intégrée à chaque carte du registre des tâches ; aucun canal externe (e-mail, SMS ou WhatsApp) n'est prétendu.

## Sécurité

- RLS limite la lecture aux membres actifs qui participent à la tâche ou disposent d'un rôle responsable.
- Les écritures passent exclusivement par la RPC `add_organization_task_comment`.
- La RPC vérifie l'identité, l'adhésion active, l'accès à la tâche, l'état de la tâche et la longueur du message.
- Les commentaires sont append-only : aucun droit client de création directe, modification ou suppression.
- La fonction est `SECURITY DEFINER`, son `search_path` est épinglé et son exécution est accordée uniquement au rôle authentifié après révocation des privilèges publics/anon.

## Validation

Les assertions PostgreSQL couvrent la lecture par le responsable attribué, l'ajout d'une réponse, les notifications réciproques, l'événement d'audit, le refus d'accès d'un tiers et l'immutabilité des commentaires. La CI vérifie également les contrats de migration, TypeScript, ESLint, les tests unitaires, le build et les tests d'intégration Supabase.
