# Moteur d’automatisations Pactora

## Architecture

Pactora conserve son éditeur visuel `@workflowbuilder/sdk` et délègue la durabilité de l’exécution au Workflow SDK open source de Vercel (`workflow`, licence Apache-2.0). En production sur Vercel, les files, reprises, journaux et attentes durables sont gérés par Vercel Workflows. En développement local, le SDK utilise son moteur local.

- `src/workflows/organization-automation.ts` : interpréteur du graphe et étapes idempotentes.
- `POST .../workflows/[workflowId]/runs` : vérifie l’utilisateur, le rôle, le déclencheur manuel et démarre une exécution.
- `GET .../workflows/[workflowId]/runs` : historique privé des 20 dernières exécutions.
- `organization_workflow_runs` : état applicatif et journal des étapes, lisibles uniquement par les membres de l’organisation.
- Le runtime Vercel conserve séparément son journal durable et reprend automatiquement les étapes interrompues.

## Étapes actuellement exécutables

| Type | Comportement |
|---|---|
| `pactora-manual-trigger` | Déclencheur manuel autorisé |
| `pactora-notification` | Notification interne à tous les membres actifs |
| `pactora-delay` | Attente durable de minutes, heures ou jours |
| `pactora-condition` | Branche vraie/fausse selon une variable de contexte |

Les autres types visibles dans la palette (événement, planification, webhook, document et tâche) ne sont pas encore exécutés. Le moteur échoue explicitement au lieu de simuler leur réussite.

## Garde-fous

- Autorisation par appartenance active et rôle, avant lancement.
- Limite de cinq lancements par scénario et par minute.
- Graphe limité à 100 étapes par exécution et refus des cycles.
- Délais limités à 365 jours.
- Notifications dédupliquées par exécution et nœud.
- Aucun code utilisateur ou script arbitraire n’est exécuté.
- Historique isolé par organisation et accès en écriture réservé au service role.

## Coûts et déploiement

Le SDK est open source. Le World managé Vercel facture séparément les invocations de fonctions, les événements de workflow, les files et le stockage selon l’offre et l’usage. Aucun lancement de workflow de production n’a été effectué pendant l’intégration. Vérifier les tarifs et quotas du compte avant d’activer une utilisation réelle à grande échelle.
