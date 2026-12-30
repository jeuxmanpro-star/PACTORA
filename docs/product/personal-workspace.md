# PACTORA — Espace personnel

## Purpose
L'espace personnel est distinct des espaces d'organisation. Il permet à un utilisateur de conserver ses propres documents administratifs et de suivre leurs dates d'expiration sans les rendre visibles à ses organisations.

## Parcours couvert
1. Un utilisateur authentifié ouvre **Espace personnel** depuis la navigation Workspace.
2. Il ajoute un document, choisit une catégorie, un titre et, facultativement, une date d'expiration et une note.
3. Le serveur valide le nom, le type MIME, la taille (50 Mio maximum) et la signature réelle du fichier.
4. Le fichier est envoyé dans le bucket privé `pactora-personal-documents`, sous un chemin contenant l'identifiant du propriétaire, du document et de la version.
5. Le serveur calcule SHA-256 et enregistre une version immuable.
6. Le propriétaire consulte les métadonnées, le journal des événements et l'historique, puis télécharge via une URL signée de courte durée.
7. Il peut téléverser une nouvelle version : le serveur sérialise les écritures par document, attribue le numéro suivant et conserve chaque fichier précédent avec son SHA-256.
8. Il peut archiver ou restaurer le dossier sans effacer ses versions ni son historique ; l'archivage ne révoque pas le téléchargement des fichiers par leur propriétaire.
9. Les dates d'expiration sont visibles dans le coffre et les documents expirés/à renouveler sont comptabilisés.
10. Un moteur quotidien crée des rappels privés à 30, 7 et 1 jour avant expiration, le jour J, puis à 1, 7 et 30 jours de retard. Le propriétaire peut les marquer comme lus depuis son centre personnel.

## Catégories
Identité, études, emploi, finances, documents administratifs de santé, logement, juridique, attestations/certificats et autre.

## Sécurité
- Les tables personnelles utilisent `owner_user_id = auth.uid()` dans leurs politiques RLS.
- Les objets Storage sont privés ; le téléchargement exige une version enregistrée et le propriétaire authentifié.
- Les chemins sont déterminés côté serveur et ne sont pas fournis par le navigateur.
- Les versions et événements sont en lecture seule côté client après insertion ; aucune politique client de suppression n'est créée.
- Les identifiants de document et de version sont revalidés dans chaque action et route.
- Les espaces personnels ne sont pas liés à une organisation et ne sont jamais visibles par un membre d'organisation par simple appartenance.

## Rappels d'expiration
Le cron quotidien existant appelle le processeur personnel en plus du processeur des obligations contractuelles. Les rappels sont stockés dans un journal distinct du centre de notifications d'organisation, car le coffre personnel n'appartient à aucun tenant. RLS limite la lecture au propriétaire ; l'accusé de lecture passe par une RPC contrôlée. Les clés uniques propriétaire/document/date/checkpoint rendent les relances idempotentes. Les points de contrôle sont 30, 7 et 1 jour avant l'échéance, le jour J, puis 1, 7 et 30 jours après. Si un document est archivé ou sa date d'expiration modifiée, tous les rappels devenus obsolètes sont marqués comme remplacés sans être supprimés. Les fenêtres de reprise couvrent les exécutions manquées et les rappels ne déclenchent pas d'e-mail, SMS ou WhatsApp.

## Limites actuelles
La création, la consultation, le téléchargement, l'archivage/restauration, le versionnement immuable, le hash, l'historique et les rappels d'expiration in-app sont inclus. L'export complet et la politique de conservation/suppression restent des chantiers ultérieurs. Le contrôle du type de fichier n'est pas un antivirus ni une analyse approfondie de contenu.

## Critères de complétion de cette tranche
- Un utilisateur peut créer et consulter son coffre personnel.
- Aucun autre compte ne peut lire les métadonnées, les événements ou les objets.
- Les fichiers ne sont pas publiés et les liens de téléchargement expirent rapidement.
- Les versions sont identifiées par SHA-256 et ne sont pas modifiables via les privilèges client.
- L'archivage est non destructif et les transitions sont journalisées.


## Partage externe à durée limitée

Le propriétaire peut créer un lien pour une version précise du document, avec permission de consultation ou de consultation+téléchargement. Chaque lien expire au plus tard après 30 jours, possède un plafond d'accès, et peut être révoqué immédiatement. Le jeton aléatoire de 256 bits n'est jamais stocké en clair : seule son empreinte SHA-256 est conservée. La résolution publique passe par une route serveur sans session utilisateur et par une fonction SQL réservée à `service_role`. Les liens ne donnent jamais accès au coffre, aux autres versions ou à l'historique. Les URL de partage sont exclues de l'indexation et les réponses de fichiers sont privées, sans cache et sans referrer.

La permission « consultation » évite de proposer le téléchargement dans l'interface et force une réponse inline ; elle ne peut toutefois pas empêcher une personne autorisée de faire une capture d'écran ou de copier le contenu affiché. Le plafond d'accès compte les résolutions de lien, y compris les chargements d'aperçu. Le propriétaire peut consulter l'état des liens depuis la fiche du document et révoquer chacun d'eux. Un journal append-only enregistre la création, les consultations, les téléchargements et les révocations ; il est visible uniquement par le propriétaire. Les événements ne contiennent ni jeton, ni empreinte de jeton, ni chemin Storage, ni URL signée.


## Conservation et suppression définitive

Le propriétaire peut demander la suppression définitive d'un document actif ou archivé depuis sa fiche. La confirmation passe par une action serveur authentifiée ; aucun identifiant propriétaire n'est accepté depuis le navigateur. La préparation transactionnelle place le dossier en état `deletion_pending`, révoque immédiatement tous ses liens de partage et remplace les rappels encore actifs. Les téléchargements et les nouveaux partages sont alors bloqués.

Le serveur supprime les objets du bucket privé par lots idempotents. Si Storage échoue après une suppression partielle, le dossier reste en attente, les liens restent révoqués et le propriétaire peut relancer l'opération. La finalisation SQL vérifie qu'aucun objet Storage ne subsiste sous le préfixe propriétaire/document avant de passer à `deleted`. Un dossier déjà supprimé peut être relancé sans effet secondaire.

Les octets des fichiers sont supprimés. Le registre conserve un tombstone minimal, les identifiants/numéros de versions, les empreintes SHA-256, les événements historiques et l'événement de suppression ; les liens de partage restent révoqués. Le titre et les champs descriptifs du dossier sont remplacés/vidés. Cette conservation d'éléments de preuve permet de tracer la suppression sans conserver le contenu binaire. Le coffre ne présente plus le dossier supprimé et sa fiche n'est plus accessible.

Les artefacts contractuels Pactora Sign et leurs dossiers de preuve ne sont pas concernés : cette opération s'applique exclusivement au coffre personnel.


## Vérification d'intégrité des versions

Depuis la fiche d'un document, le propriétaire peut vérifier chaque version indépendamment. Le serveur relit l'objet depuis le bucket privé, compare sa taille à la taille enregistrée et recalcule son SHA-256. Le navigateur ne fournit jamais le chemin Storage ni les empreintes de référence.

Chaque contrôle est inscrit dans un registre append-only, lié au propriétaire, au document et à la version. Un verrou transactionnel et un délai minimal de 30 secondes par version limitent les contrôles répétés et concurrents. Les résultats possibles sont : `verified`, `checksum_mismatch`, `size_mismatch` et `storage_error`. Le propriétaire peut consulter le dernier résultat par version ; l'historique complet reste disponible dans le registre sécurisé. Les clients authentifiés ne peuvent ni créer, ni modifier, ni supprimer directement ces contrôles. Les contrôles ne modifient jamais le fichier ni son empreinte de référence.

Un résultat de divergence signale une anomalie d'intégrité et ne répare ni ne remplace automatiquement le fichier. Une erreur temporaire de stockage peut être relancée.


## Corbeille et fenêtre de récupération

La suppression depuis la fiche déplace le document dans une corbeille privée pendant 30 jours. Le statut précédent (actif ou archivé), la date de mise en corbeille et l'échéance de purge sont conservés côté serveur. Les fichiers, toutes les versions, leurs empreintes et l'historique restent dans le bucket privé pendant cette fenêtre.

Tous les liens de partage sont révoqués dans la même transaction que le déplacement vers la corbeille ; les rappels encore actifs sont remplacés. Aucun nouveau partage, téléchargement ou ajout de version n'est autorisé tant que le document est dans la corbeille. Le propriétaire peut restaurer le document avant l'échéance : il revient exactement à son état précédent (actif ou archivé). Les liens précédemment révoqués ne sont jamais réactivés automatiquement.

La suppression définitive n'est possible qu'après l'expiration des 30 jours. La préparation SQL refuse toute purge anticipée, puis le serveur supprime les objets Storage par lots et finalise uniquement après vérification de l'absence de tous les objets, y compris les orphelins. En cas d'échec partiel, le document reste en attente de purge et l'opération peut être relancée. Les artefacts Pactora Sign et dossiers de preuve restent hors de ce cycle.


### Purge automatique après échéance

Un cron quotidien sécurisé traite au maximum 10 documents expirés par exécution. Il utilise le secret CRON_SECRET, sélectionne uniquement les dossiers en corbeille dont l'échéance est passée, réutilise les RPC de préparation et de finalisation, supprime les objets privés par lots de 100 et conserve les dossiers en attente si un lot Storage échoue. Les exécutions sont relançables ; les traitements manuels et automatiques partagent les mêmes contrôles SQL. Les erreurs partielles sont remontées avec un statut HTTP 207 pour permettre la surveillance et une nouvelle tentative le lendemain.


## Export complet du coffre

Le propriétaire peut télécharger une archive ZIP privée via `GET /api/personal/export`. Le serveur vérifie la session et le propriétaire, relit les objets du bucket privé, recalcule taille et SHA-256, refuse une archive contenant une version altérée ou manquante, et inclut un manifeste ainsi qu'une empreinte SHA-256. Aucun jeton de partage, secret ou URL signée n'est exporté. L'archive est générée à la demande et n'est pas conservée sur le serveur.


## Confidentialité des brouillons hors ligne

Le titre, le type de document et le contenu métier sont réunis dans une même enveloppe AES-GCM authentifiée. Les colonnes SQLite de titre et de type ne conservent qu'une valeur générique ; elles ne révèlent plus le nom du client ou la nature précise du document. Les identifiants de cloisonnement, les révisions et les horodatages restent des métadonnées techniques nécessaires au stockage et au contrôle de concurrence. Les anciennes lignes en clair et les premières lignes déjà chiffrées v1 sont migrées au premier accès, avec une écriture conditionnelle sur la révision et la valeur d'origine.
