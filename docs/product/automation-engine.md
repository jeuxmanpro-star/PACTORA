# Moteur d’automatisations Pactora

## Architecture

Pactora conserve son éditeur visuel `@workflowbuilder/sdk` et délègue la durabilité de l’exécution au Workflow SDK open source de Vercel (`workflow`, licence Apache-2.0). En production sur Vercel, les files, reprises, journaux et attentes durables sont gérés par Vercel Workflows. En développement local, le SDK utilise son moteur local.

- `src/workflows/organization-automation.ts` : interpréteur du graphe et étapes idempotentes.
- `POST .../workflows/[workflowId]/runs` : vérifie l’utilisateur, le rôle et le déclencheur manuel, puis démarre une exécution.
- `PATCH .../workflows/[workflowId]/runs` : active ou désactive les déclenchements automatiques.
- `GET .../workflows/[workflowId]/runs` : historique privé des 20 dernières exécutions et état d’activation.
- `src/lib/automations/dispatch-event.ts` : recherche les scénarios actifs qui écoutent un événement et démarre leur exécution durable.
- `POST /api/webhooks/workflows/[endpointId]` : vérifie la signature HMAC, l’horodatage et la clé d’idempotence avant de créer une exécution durable.
- `.../workflows/[workflowId]/webhooks` : provisionne, renouvelle, consulte et révoque les accès webhook ; le secret brut n’est montré qu’une fois.
- `src/app/app/[organizationId]/tasks/page.tsx` : espace de consultation des tâches générées par les automatisations.
- `organization_tasks` : tâches d’organisation avec priorité, échéance, état et origine du scénario.
- `organization_workflow_runs` : état applicatif et journal des étapes, lisibles uniquement par les membres de l’organisation.
- Le runtime Vercel conserve séparément son journal durable et reprend automatiquement les étapes interrompues.

## Étapes actuellement exécutables

| Type | Comportement |
|---|---|
| `pactora-manual-trigger` | Déclencheur manuel autorisé |
| `pactora-trigger` | Déclencheur événementiel ; raccordé à `form.response.created`, `document.created`, `document.issued`, `payment.recorded` et `contract.updated` |
| `pactora-schedule` | Déclencheur quotidien, chaque lundi ou le premier jour du mois, selon le fuseau de l’organisation |
| `pactora-webhook-trigger` | Déclencheur HTTP POST authentifié par HMAC-SHA256, avec anti-rejeu et idempotence |
| `pactora-notification` | Notification interne à tous les membres actifs |
| `pactora-task-action` | Crée une tâche réelle, avec titre, description, priorité et échéance, visible dans le module Tâches |
| `pactora-document-action` | Crée un devis, une facture ou une facture pro forma en brouillon, avec numérotation et totaux calculés en base |
| `pactora-delay` | Attente durable de minutes, heures ou jours |
| `pactora-condition` | Branche vraie/fausse selon une variable de contexte |

Les événements commerciaux `document.created`, `document.issued`, `payment.recorded` et `contract.updated` sont transmis au moteur depuis les actions métier après confirmation de leur enregistrement. Les échecs d’automatisation sont journalisés sans annuler l’action métier déjà validée. Les planifications sont réclamées une fois par jour par le cron sécurisé, avec une clé unique par période pour empêcher les doublons. Les webhooks entrants sont associés à un déclencheur enregistré. Chaque endpoint possède un secret aléatoire affiché une seule fois ; le secret est chiffré en AES-256-GCM au repos avec la clé `WEBHOOK_ENCRYPTION_KEY` déjà utilisée par le moteur de webhooks sortants. Le client signe `timestamp + "." + Idempotency-Key + "." + corps JSON brut` avec HMAC-SHA256 et comme clé le secret brut : la clé d’idempotence est donc authentifiée et ne peut pas être remplacée pour rejouer un même événement sous un nouvel identifiant. PACTORA compare la signature en temps constant, refuse les horodatages distants de plus de cinq minutes, accepte uniquement JSON, limite le corps à 48 Ko et applique un quota atomique de 120 livraisons authentifiées par minute et par endpoint (réponse `429` avec `Retry-After` au dépassement). Une même clé avec un contenu différent est rejetée en `409`; une livraison identique déjà acceptée ne relance pas le scénario. Les livraisons authentifiées sont historisées et reliées à leur exécution. Une rotation invalide immédiatement le secret précédent.

## Garde-fous

- Autorisation par appartenance active et rôle, avant lancement.
- Limite de cinq lancements par scénario et par minute.
- Graphe limité à 100 étapes par exécution et refus des cycles.
- Délais limités à 365 jours.
- Notifications dédupliquées par exécution et nœud.
- Tâches dédupliquées par exécution et nœud grâce à une contrainte unique en base.
- Les tâches sont lisibles par les membres actifs de l’organisation ; seule l’exécution serveur peut en créer.
- Un scénario doit être activé explicitement avant de recevoir les événements.
- Un événement de formulaire ne peut lancer qu’une seule exécution par scénario grâce à une contrainte unique en base ; les doublons sont ignorés.
- Aucun code utilisateur ou script arbitraire n’est exécuté.
- Les endpoints webhook n’exposent jamais le secret après sa génération ; les tables de secrets chiffrés et de livraisons ne sont accessibles qu’au service role ; le secret brut n’est jamais persisté.
- Historique isolé par organisation et accès en écriture réservé au service role.

## Coûts et déploiement

Le SDK est open source. Le World managé Vercel facture séparément les invocations de fonctions, les événements de workflow, les files et le stockage selon l’offre et l’usage. Aucun lancement de workflow de production n’a été effectué pendant l’intégration. Vérifier les tarifs et quotas du compte avant d’activer une utilisation réelle à grande échelle.


## Création de documents depuis une automatisation

Le nœud « Créer un document » produit un devis, une facture ou une facture pro forma en brouillon. Il réutilise la numérotation atomique de l'organisation et le calcul des totaux côté PostgreSQL. Les lignes sont validées, le contact éventuel doit appartenir à l'organisation et ne pas être archivé. Chaque document porte l'origine du scénario et de l'étape ; une contrainte unique garantit qu'une reprise du workflow ne crée pas un second document.

Les reçus de paiement ne sont volontairement pas fabriqués par cette action : un reçu PACTORA est une preuve comptable immuable émise exclusivement par l'enregistrement d'un paiement réel sur une facture. La création automatisée d'un reçu doit donc passer par une future action dédiée à l'enregistrement contrôlé d'un paiement, avec montant, méthode et contrôle du solde.

## Variables disponibles après un paiement

Lorsqu’un scénario démarre sur `payment.recorded`, le moteur relit le paiement et son reçu depuis la base de données. Il ne se fie pas aux montants fournis par le payload de l’événement. Le reçu doit exister et correspondre exactement au montant et à la devise du paiement ; sinon l’exécution s’arrête.

Variables utilisables dans les nœuds suivants :

- `{{payment.id}}`, `{{payment.amountMinor}}`, `{{payment.currency}}`, `{{payment.paymentDate}}`, `{{payment.method}}`, `{{payment.reference}}`.
- `{{receipt.id}}`, `{{receipt.number}}`, `{{receipt.issueDate}}`, `{{receipt.amountMinor}}`, `{{receipt.currency}}`, `{{receipt.documentNumber}}`, `{{receipt.href}}`.
- `{{document.id}}`, `{{document.number}}`, `{{document.type}}` désignent la facture payée.

Les montants sont exposés en unités mineures sous forme de chaînes afin d’éviter toute perte de précision sur les grands montants. Le workflow ne crée pas un second reçu : il référence le reçu immuable émis par le trigger PostgreSQL lors de l’enregistrement réel du paiement.
