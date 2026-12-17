# Pactora Sign — circuit de signature électronique

## Modèle de données

Le noyau de signature repose sur trois registres tenant-scoped :

- `signature_envelopes` fige le document, sa version exacte, le titre, le message, la date d'expiration, l'ordre de signature et l'état du circuit.
- `signature_participants` conserve l'identité déclarée du signataire, son adresse électronique, son rang, l'empreinte SHA-256 du jeton d'accès et les données de consentement.
- `signature_events` consigne les événements de cycle de vie dans un journal append-only.

Une enveloppe référence une version documentaire précise, et non simplement le document mutable. Les clés étrangères composites empêchent de relier une version d'une autre organisation.

## Cycle couvert

1. Un responsable crée un brouillon avec 1 à 20 participants et choisit un circuit parallèle ou séquentiel.
2. Le serveur génère des jetons aléatoires à usage unique côté application ; seule leur empreinte SHA-256 est conservée en base.
3. Le responsable envoie le circuit. Une enveloppe envoyée ne peut plus être remplacée par un autre document.
4. Le signataire ouvre un lien tokenisé ; la fonction publique ne révèle que les informations minimales liées à ce jeton.
5. Le signataire confirme son nom et accepte explicitement le texte de consentement. Le verrouillage transactionnel empêche une double validation concurrente.
6. Le circuit passe à « en cours », puis « terminé » lorsque tous les participants ont signé. Un responsable peut révoquer un circuit encore ouvert.

Les transitions sont enregistrées dans le journal de preuves et les événements d'audit de l'organisation. Les événements de signature ne sont pas modifiables ou supprimables.

## Aperçu sécurisé et préalable obligatoire à la signature\n\nLe signataire doit maintenant consulter le PDF exact référencé par l’enveloppe avant de pouvoir signer. Le serveur valide le jeton, l’état du circuit, l’échéance, l’ordre séquentiel et la version figée. Seuls les PDF de moins de 50 Mio sont présentés. La lecture initiale fait passer le participant à `viewed` et inscrit un événement dans le registre immuable.\n\nLa résolution du chemin Storage est réservée au rôle `service_role` côté serveur ; le navigateur ne reçoit qu’une URL signée temporaire de 120 secondes. Aucun chemin Storage ni octet du document n’est renvoyé par les RPC anonymes. La RPC de signature refuse désormais un participant qui n’a pas l’état `viewed`. Si l’aperçu n’est pas disponible, la signature reste bloquée.\n\n## Limites et exigences avant mise en production

Cette livraison constitue le noyau transactionnel et le contrat de données de Pactora Sign. Elle ne comprend pas encore l'envoi d'e-mails, la page publique de signature, le rendu PDF final avec certificat de preuve, ni l'intégration des événements Sign dans la chronologie documentaire. Ces composants doivent être livrés avant d'annoncer un parcours utilisateur complet.

La méthode actuelle est une signature électronique simple fondée sur un nom saisi et un consentement explicite. Elle ne doit pas être présentée comme une signature électronique avancée ou qualifiée, ni comme une vérification d'identité. La conformité applicable dépendra des juridictions ciblées et nécessitera une analyse juridique et technique dédiée.

## Contrôles de sécurité

- accès interne réservé aux responsables actifs de l'organisation ;
- jetons bruts non stockés en base ;
- lecture publique limitée à un jeton valide ;\n- aperçu PDF préalable, limité à la version figée et à un lien temporaire ;\n- chemin Storage résolu uniquement par une RPC `service_role` côté serveur ;\n- signature impossible tant que l’événement `viewed` n’a pas été enregistré ;
- liaison stricte à l'organisation, au document et à la version source ;
- expiration maximale de 90 jours ;
- limites de 20 participants et contrôle de l'ordre séquentiel ;
- verrouillage transactionnel à la signature ;
- journal d'événements immuable ;
- aucune URL Storage ni aucun octet de document renvoyé par les RPC publics.
