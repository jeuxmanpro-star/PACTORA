# Trust SLA & Escalation Engine

## Règles de traitement
Chaque affectation conserve son SLA initial de 48 heures. Le moteur produit trois niveaux persistants, chacun au plus une fois par affectation :
- `warning_24h` : rappel après 24 heures d'affectation ;
- `overdue_48h` : échéance SLA de 48 heures dépassée ;
- `critical_72h` : dépassement de 24 heures supplémentaires.

Ces seuils sont des objectifs opérationnels internes, non des obligations légales ou réglementaires. Les évaluations ignorent les affectations libérées/terminées, les reviewers désactivés et les documents qui ne sont plus dans un état actionnable.

## Notifications et audit
Chaque escalade génère une notification privée au reviewer affecté. Les événements de création et de lecture sont append-only. La notification peut être marquée comme lue uniquement par son destinataire actif via une RPC réservée à `service_role`. Les insertions sont idempotentes grâce aux contraintes uniques par affectation/niveau et reviewer/escalade.

## Déclenchement
Le traitement est lancé explicitement depuis la console. Aucun cron, ordonnanceur, email, SMS ou webhook de notification n'est installé. Si personne ne déclenche le traitement, les seuils ne sont pas matérialisés dans le centre de notifications ; l'échéance et les retards restent calculables depuis les affectations.

## Indicateurs reviewer
Le centre affiche les affectations actives, celles dont le délai de 48 heures est dépassé, le total clôturé et la durée moyenne entre prise en charge et clôture. Ces mesures sont descriptives et ne constituent ni un classement ni un jugement de performance.

## Sécurité et limites
Les tables sont privées au rôle de service ; les actions serveur authentifient la session et vérifient le reviewer actif. Les RPC vérifient le claim `service_role`. Les notifications ne sont visibles que par leur destinataire dans le composant serveur. Pas de réattribution automatique, de rôle superviseur, de provisioning reviewer, de canal externe ou d'exécution planifiée.
