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
10. Un moteur quotidien crée des rappels privés à 30, 7 et 1 jour avant expiration, le jour J, puis à 1, 7 et 30 jours de retard. Le propriétaire peut les marquer comme lus depuis son centre personnel.\n11. Le propriétaire peut exporter son coffre complet dans une archive ZIP privée : documents actifs et archivés, chaque version, manifeste JSON, empreintes SHA-256, événements et rappels.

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
La création, la consultation, le téléchargement, l'archivage/restauration, le versionnement immuable, le hash, l'historique et les rappels d'expiration in-app sont inclus. Le partage explicite à durée limitée, l'export complet et la politique de conservation/suppression sont des chantiers ultérieurs. Le contrôle du type de fichier n'est pas un antivirus ni une analyse approfondie de contenu.

## Critères de complétion de cette tranche
- Un utilisateur peut créer et consulter son coffre personnel.
- Aucun autre compte ne peut lire les métadonnées, les événements ou les objets.
- Les fichiers ne sont pas publiés et les liens de téléchargement expirent rapidement.
- Les versions sont identifiées par SHA-256 et ne sont pas modifiables via les privilèges client.
- L'archivage est non destructif et les transitions sont journalisées.
