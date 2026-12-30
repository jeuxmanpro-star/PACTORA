# Pactora Sign — circuit de signature électronique

## Modèle de données

Le noyau de signature repose sur trois registres tenant-scoped :

- `signature_envelopes` fige le document, sa version exacte, le titre, le message, la date d'expiration, l'ordre de signature et l'état du circuit.
- `signature_participants` conserve l'identité déclarée du signataire, son adresse électronique, son rang, l'empreinte SHA-256 du jeton d'accès et les données de consentement.
- `signature_events` consigne les événements de cycle de vie dans un journal append-only.

Une enveloppe référence une version documentaire précise, et non simplement le document mutable. Les clés étrangères composites empêchent de relier une version d'une autre organisation.

## Préparation du circuit dans l’espace de travail

Le formulaire de création utilise maintenant le coffre documentaire de l’organisation : le responsable choisit un document actif puis une version PDF précise. Seules les versions PDF privées disposant d’une empreinte SHA-256 enregistrée sont proposées. Le serveur revalide l’organisation, le document actif, le type MIME, la taille maximale de 50 Mio et le format de l’empreinte avant de créer le circuit.

Les participants sont saisis dans un formulaire structuré (nom et e-mail), avec ajout/retrait de lignes et un ordre calculé automatiquement. La limite de 20 participants, l’unicité des e-mails et des rangs, ainsi que la validation des noms et adresses restent imposées côté serveur et dans la RPC. Les liens de signature sont affichés après création ; si l’activation échoue, ils restent accessibles dans le résultat afin d’éviter de perdre les seuls jetons bruts disponibles.

## Cycle couvert

1. Un responsable crée un brouillon avec 1 à 20 participants et choisit un circuit parallèle ou séquentiel.
2. Le serveur génère des jetons aléatoires à usage unique côté application ; seule leur empreinte SHA-256 est conservée en base.
3. Le responsable envoie le circuit. Une enveloppe envoyée ne peut plus être remplacée par un autre document.
4. Le signataire ouvre un lien tokenisé ; la fonction publique ne révèle que les informations minimales liées à ce jeton.
5. Le signataire confirme son nom et accepte explicitement le texte de consentement. Le verrouillage transactionnel empêche une double validation concurrente.
6. Le circuit passe à « en cours », puis « terminé » lorsque tous les participants ont signé. Un responsable peut révoquer un circuit encore ouvert.

Les transitions sont enregistrées dans le journal de preuves et les événements d'audit de l'organisation. Les événements de signature ne sont pas modifiables ou supprimables.

## Aperçu sécurisé et préalable obligatoire à la signature

Le signataire doit maintenant consulter le PDF exact référencé par l’enveloppe avant de pouvoir signer. Le serveur valide le jeton, l’état du circuit, l’échéance, l’ordre séquentiel et la version figée. Seuls les PDF de moins de 50 Mio sont présentés. La lecture initiale fait passer le participant à `viewed` et inscrit un événement dans le registre immuable.

La résolution du chemin Storage est réservée au rôle `service_role` côté serveur ; le navigateur ne reçoit qu’une URL signée temporaire de 120 secondes. Aucun chemin Storage ni octet du document n’est renvoyé par les RPC anonymes. La RPC de signature refuse désormais un participant qui n’a pas l’état `viewed`. Si l’aperçu n’est pas disponible, la signature reste bloquée.

## Certificat de preuve et archivage

Après la signature de tous les participants, un responsable actif peut générer un certificat PDF. Le serveur re-télécharge la version source, recalcule son SHA-256 et refuse la génération si l'empreinte ne correspond plus à celle enregistrée. Le certificat consigne l'identifiant du circuit, le document et sa version, les empreintes source, les signataires, les dates de consultation et de signature, les consentements et les événements conservés. Le certificat et son empreinte sont enregistrés dans `signature_artifacts`, avec une contrainte d'unicité par enveloppe et un journal append-only. Le téléchargement est réservé aux responsables et vérifie à nouveau le SHA-256 du certificat. Le PDF source n'est pas modifié : le certificat est une pièce probante séparée.

## Limites et exigences avant mise en production

Le parcours inclut désormais une page publique tokenisée, un aperçu préalable du PDF figé, la signature par nom déclaré et consentement, la chronologie documentaire, ainsi qu'un certificat PDF généré après complétion du circuit. Le certificat est conservé en stockage privé avec son SHA-256 et l'empreinte du PDF source. Son téléchargement recalcule et vérifie l'empreinte avant de retourner le fichier. L'envoi automatique des e-mails reste à réaliser.

La méthode actuelle est une signature électronique simple fondée sur un nom saisi et un consentement explicite. Elle ne doit pas être présentée comme une signature électronique avancée ou qualifiée, ni comme une vérification d'identité. La conformité applicable dépendra des juridictions ciblées et nécessitera une analyse juridique et technique dédiée.

## Contrôles de sécurité

- accès interne réservé aux responsables actifs de l'organisation ;
- jetons bruts non stockés en base ;
- lecture publique limitée à un jeton valide ;
- aperçu PDF préalable, limité à la version figée et à un lien temporaire ;
- chemin Storage résolu uniquement par une RPC `service_role` côté serveur ;
- signature impossible tant que l’événement `viewed` n’a pas été enregistré ;
- liaison stricte à l'organisation, au document et à la version source ;
- expiration maximale de 90 jours ;
- limites de 20 participants et contrôle de l'ordre séquentiel ;
- verrouillage transactionnel à la signature ;
- journal d'événements immuable, y compris la génération du certificat ;
- certificat PDF séparé, lié à la version source et protégé par deux empreintes SHA-256 ;
- téléchargement du certificat réservé aux responsables et vérifié à chaque accès ;
- aucune URL Storage ni aucun octet de document renvoyé par les RPC publics.


## Signature manuscrite et PDF final

La page publique de signature recueille maintenant un tracé manuscrit dans un canvas (souris, tactile ou stylet). Le navigateur transmet un PNG borné en taille et dimensions ; le serveur contrôle l'en-tête PNG, calcule son SHA-256 et l'archive dans le stockage privé de l'organisation. La RPC lie ensuite le chemin et l'empreinte au participant après validation du jeton, de l'état « consulté », de l'échéance et de l'ordre du circuit. En cas d'échec de la transaction, l'objet temporaire est supprimé.

Après la dernière signature, un responsable peut assembler le PDF final. PACTORA vérifie l'empreinte du PDF source et de chaque image manuscrite, conserve toutes les pages originales, puis ajoute une annexe de signatures indiquant les noms déclarés, adresses, dates, consentements et empreintes des images. Le PDF final et le certificat de preuve sont deux artefacts privés distincts, téléchargeables après contrôle SHA-256.

Cette annexe constitue une preuve visuelle et technique rattachée au circuit ; elle ne réalise pas une signature cryptographique PDF PAdES, ne certifie pas l'identité des signataires et ne prétend pas être une signature avancée ou qualifiée. La messagerie d'invitation reste manuelle tant qu'un fournisseur e-mail transactionnel n'est pas configuré et testé.

