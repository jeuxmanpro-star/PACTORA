# Pactora Sign — signatures électroniques

Pactora Sign sépare la signature des parties de l'approbation interne à quatre yeux.

## Parcours livré dans cette tranche

Un gestionnaire d'organisation ouvre un document du coffre privé, choisit une version précise et ajoute jusqu'à dix signataires externes. Chaque signataire reçoit un lien individuel généré avec 256 bits d'aléa cryptographique. Seule l'empreinte SHA-256 du jeton est stockée. Les adresses e-mail doivent être distinctes. L'expiration sélectionnable dans l'interface est comprise entre un et sept jours.

Le destinataire n'a pas besoin de compte Pactora. La page publique :
- vérifie le jeton auprès de la fonction SQL de redemption ;
- produit côté serveur une URL Storage signée de cinq minutes vers la version exacte ;
- vérifie que le checksum de cette version correspond à l'empreinte enregistrée dans la demande ;
- affiche un PDF ou une image dans la page, ou un lien d'ouverture pour les autres formats ;
- demande le nom déclaré, le choix de signer/refuser et le consentement explicite en cas de signature ;
- refuse l'action si un signataire précédent n'a pas terminé.

Les gestionnaires voient les demandes créées et le statut de chaque signataire dans la fiche du document. Le socle SQL permet d'annuler une demande active : les signataires non terminés sont révoqués et les anciens jetons sont invalidés. Une invitation externe non signée peut être renouvelée en remplaçant atomiquement son empreinte ; l'ancien lien cesse immédiatement de fonctionner. Le renouvellement ne prolonge pas la durée de vie de la demande elle-même. Ces opérations sont réservées aux gestionnaires et produisent des événements append-only. Ils peuvent exporter un dossier de preuve JSON depuis cette fiche : il regroupe la demande, le document/version et son SHA-256, les signataires, les consentements, les résultats de transmission e-mail et les événements horodatés. L'export est réservé aux gestionnaires actifs de l'organisation et n'inclut jamais les jetons d'invitation. Les anciennes versions qui n'avaient pas encore de checksum sont vérifiées côté serveur depuis le stockage privé et reçoivent leur empreinte SHA-256 avant la création de la demande ; les nouveaux téléversements enregistrent cette empreinte dès l'import. Les liens ne sont affichés qu'une seule fois à la création : il faut les copier et les transmettre immédiatement. Aucun jeton brut n'est récupérable depuis la base.

## Limites de livraison

L'envoi transactionnel est intégré via Resend lorsque \`RESEND_API_KEY\` et \`PACTORA_FROM_EMAIL\` sont configurés côté serveur. Le fournisseur doit accepter l'adresse expéditrice (domaine vérifié en production). Les appels utilisent une clé d'idempotence par invitation et le statut de transmission est journalisé. Sans ces variables, la distribution reste manuelle via les liens copiables. Les gestionnaires disposent désormais de contrôles pour annuler une demande active et renouveler un lien externe non signé. Après rotation, Pactora tente de transmettre le nouveau lien par e-mail et journalise le résultat. Si Resend n'est pas configuré ou si l'envoi échoue, le nouveau lien reste affiché une seule fois pour une transmission manuelle. Chaque renouvellement utilise une clé d'idempotence distincte, dérivée de l'empreinte du nouveau jeton, afin que le fournisseur ne déduplique pas l'e-mail avec l'invitation précédente. Le PDF final consolidé, les certificats, la signature dessinée, la vérification d'identité renforcée et l'intégration à un prestataire de services de confiance restent à réaliser. Le statut `sent` signifie que Resend a accepté la requête ; il ne garantit pas que le message est arrivé dans la boîte de réception. Le suivi réel de livraison, des rebonds et des plaintes nécessitera des webhooks. Le dossier JSON confirme que l'empreinte enregistrée correspond au checksum de la version documentaire en base au moment de l'export ; il ne re-télécharge pas le fichier pour une expertise indépendante.

La signature par nom saisi est une méthode de signature électronique avec traces d'audit. Elle n'est pas présentée comme une signature qualifiée ni comme une garantie universelle de validité juridique. Le niveau d'assurance requis dépend du pays, du type d'acte et du risque.

## Architecture et sécurité

Les tables `signature_requests`, `signature_signers` et `signature_events` sont cloisonnées par organisation. La création est atomique et réservée aux gestionnaires. Les événements sont append-only. Les écritures directes côté client sont révoquées.

Le jeton porteur est généré et haché côté serveur ; il n'est jamais persisté. La page publique utilise un client Supabase à rôle de service uniquement côté serveur pour générer une URL de téléchargement temporaire, après vérification de l'organisation logique, de l'identifiant de version et du checksum. La clé de service ne doit jamais être exposée au navigateur.

La page publique dépend de `SUPABASE_SERVICE_ROLE_KEY` côté serveur et de `NEXT_PUBLIC_APP_URL` correctement configuré en production pour construire les invitations.

L'envoi transactionnel utilise Resend si `RESEND_API_KEY` et `PACTORA_FROM_EMAIL` sont configurés côté serveur. L'adresse expéditrice doit être autorisée par le fournisseur (domaine vérifié en production). Chaque envoi initial utilise une clé d'idempotence stable ; chaque renouvellement ajoute un identifiant de tentative distinct afin de permettre l'envoi du nouveau lien ; le résultat est journalisé avec l'identifiant fournisseur ou un code d'erreur neutre. Sans configuration Resend, les liens restent copiables et aucun envoi n'est simulé.

## Preuves enregistrées

Les événements comprennent la création, l'ajout des signataires, l'ouverture de l'invitation, l'acceptation versionnée du consentement, la signature, le refus, la complétion, l'acceptation ou l'échec de transmission des invitations par e-mail, l'annulation de demande, la révocation et le renouvellement d'invitation. Chaque décision est associée à l'empreinte SHA-256 du document exact. Un lien est non réutilisable après signature ou refus.\n\nL'export JSON restitue les lignes d'événements append-only telles qu'enregistrées par Pactora. Il ne constitue pas encore une chaîne de hachage ancrée à un tiers, un horodatage qualifié ou un certificat de signature. Ces garanties nécessitent une étape d'architecture distincte.
