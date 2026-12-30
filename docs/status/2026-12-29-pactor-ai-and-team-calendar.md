# PACTORA — phase PACTOR-AI et agenda des tâches

Date : 29 décembre 2026  
Branche : `main`

## Livré sur main

### PACTOR-AI — fiabilité de la conversation

- La conversation conserve désormais le texte d'une demande lorsque le moteur ne répond pas ou dépasse le délai ; le message optimiste en échec est retiré de l'historique pour éviter de le renvoyer automatiquement une seconde fois.
- Le délai côté navigateur est borné à 30 secondes.
- La conversation défile vers le dernier échange.
- Les réponses peuvent être copiées et la conversation locale peut être effacée.
- Le statut d'en-tête a été corrigé : il indique que le contexte de l'organisation est actif, sans prétendre que le fournisseur de génération est nécessairement connecté.
- Les commandes restent explicitement en lecture seule.

### Agenda graphique des échéances

- Le module Tâches conserve ses vues Liste et Kanban et ajoute une vue Calendrier mensuelle.
- Grille de six semaines commençant le lundi, navigation mois précédent/suivant et retour à aujourd'hui.
- Chaque journée affiche les tâches dues, avec mise en évidence des éléments terminés et des priorités hautes.
- La sélection d'une journée affiche son programme et les responsables.
- Les tâches sans échéance sont comptabilisées et signalées plutôt que masquées silencieusement.
- La grille s'appuie sur les tâches existantes et n'ajoute aucune dépendance calendrier.
- Les dates sans heure sont conservées comme dates civiles afin d'éviter les décalages de jour liés au fuseau horaire.
- Tests unitaires ajoutés pour les clés de date, les valeurs invalides et la grille mensuelle.

## Recherche et décisions techniques

- **Graphiques :** Apache ECharts est une bibliothèque Apache-2.0 robuste, avec de nombreux types de graphiques et rendus SVG/Canvas. PACTORA dispose déjà de composants analytiques et de graphiques SVG maison ; une migration globale n'est pas justifiée sans besoin de visualisation manquant. Référence : https://github.com/apache/echarts
- **Calendrier :** FullCalendar Standard propose une intégration React sous licence MIT ; les modules Premium (notamment certaines vues de ressources/timeline) sont commerciaux. Pour ce bloc, une grille mensuelle légère connectée aux tâches existantes évite une dépendance et une licence supplémentaires. Références : https://fullcalendar.io/docs/react et https://fullcalendar.io/license
- **Agent IA :** Vercel AI SDK fournit une API TypeScript unifiée, du streaming et des appels d'outils. PACTOR-AI possède déjà une frontière serveur compatible OpenAI ; son évolution doit conserver l'autorisation côté serveur, les permissions par outil, les validations humaines et les journaux d'audit. Référence : https://vercel.com/docs/ai-sdk
- **Sécurité des actions :** les projets AgentGate et Callwrit illustrent des contrôles explicites ALLOW / REVIEW / BLOCK, une approbation humaine et une piste d'audit. Ces principes sont pertinents ; aucun code tiers n'a été copié. Références : https://github.com/SkyShineTH/AgentGate et https://github.com/hoangtularva/callwrit
- **Modèle :** le dossier PACTOR-AI recommande d'évaluer un modèle Qwen open-weight derrière une API compatible OpenAI. « Open source » ne signifie pas « inférence gratuite » : hébergement GPU, stockage, trafic, supervision et maintenance ont un coût. Le modèle n'est pas entraîné par PACTORA et ne doit pas être présenté comme un modèle propriétaire PACTORA.

## Limites à ne pas masquer

- Le moteur PACTOR-AI n'est actif que lorsque `PACTOR_AI_API_BASE_URL`, `PACTOR_AI_API_KEY` et `PACTOR_AI_MODEL` sont configurés côté serveur. Aucun secret n'a été ajouté à Git.
- La version actuelle ne lit pas encore le contenu intégral du coffre documentaire et n'exécute aucune action métier.
- Les propositions de création de facture, d'envoi, de signature, de paiement ou de suppression doivent rester désactivées tant que l'approbation liée à des paramètres précis, l'idempotence, la vérification des droits et l'audit ne sont pas livrés.
- Le calendrier est une vue des échéances des tâches existantes, pas encore un calendrier universel pour rendez-vous, événements externes et synchronisation Google/Outlook.
- La CI doit être vérifiée sur le SHA final de cette phase ; aucun résultat n'est déclaré vert avant la fin du workflow.
- La vue calendrier nécessite une recette visuelle sur petits écrans et un contrôle des dates dans plusieurs fuseaux horaires.

## Prochaine tranche produit

1. Ajouter une vue agenda hebdomadaire et des événements indépendants des tâches, après définition du modèle métier.
2. Ajouter des tests navigateur du calendrier (navigation, sélection, tâches non datées, responsive).
3. Connecter le fournisseur PACTOR-AI dans un environnement de test, avec budget et limitation de débit distribués.
4. Concevoir la lecture documentaire avec citations de document/version/page et contrôle d'accès à chaque récupération.
5. Ajouter ensuite les actions proposées par l'agent, avec aperçu exact et confirmation humaine avant exécution.

## Validation

Les commits de cette phase sont présents sur `main`. Les tests unitaires calendrier ont été ajoutés ; le résultat CI complet du SHA final reste à confirmer.

## Correctif de cohérence des dates — 29 décembre 2026

Après revue du calendrier et du formulaire de tâche, un risque de décalage a été corrigé :

- Les valeurs date-only sont validées comme de vraies dates civiles ; des valeurs impossibles telles que `2026-02-30` ou un mois 13 sont rejetées.
- Le formulaire d'édition, les libellés d'échéance et la grille mensuelle utilisent maintenant la même conversion locale de date.
- La journée courante est exposée avec `aria-current="date"` dans la grille, en complément de la sélection clavier/souris.
- Tests unitaires ajoutés pour les dates impossibles.

Ces changements sont livrés sur `main`. Le statut CI du SHA final doit encore être confirmé avant de considérer la phase validée.


## Durcissement PACTOR-AI Core — 29 décembre 2026

- Activation par consentement explicite au niveau de l'organisation, réservé au propriétaire ou administrateur ; état et événements stockés côté base.
- Quotas atomiques distribués : 10 requêtes / 10 minutes / utilisateur et 100 / heure / organisation. La mutation est réservée à `service_role`, les compteurs ne sont pas accessibles aux clients.
- Corps de requête limité à 80 Ko, message à 2 000 caractères, historique à huit messages ; réponses privées et non mises en cache.
- Instantané financier exécuté en `SECURITY INVOKER` sous RLS. Comptes de période exacts, sommes d'échantillon explicitement bornées aux 40 dernières lignes, montants mineurs sérialisés en texte.
- Vérification du consentement et du quota avant toute transmission au fournisseur.
- Le contrôle de production accepte `SUPABASE_SECRET_KEY` ou l'ancien `SUPABASE_SERVICE_ROLE_KEY`. Les variables PACTOR-AI sont optionnelles, mais doivent être configurées en groupe complet avec endpoint HTTPS.
- La CI laisse désormais terminer le run actif (`cancel-in-progress: false`) et utilise `npm ci` avec cache indexé par `package-lock.json`.

Aucun fournisseur IA n'a été configuré, aucune donnée n'a été envoyée à un modèle et aucune migration distante n'a été appliquée.
