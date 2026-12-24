# PACTORA — ateliers de collecte, création et intégration

Mise à jour : 24 décembre 2026.

Ce document distingue les fonctions ajoutées, les fondations enregistrées et les travaux restant à connecter. Les migrations SQL de cette livraison doivent être appliquées dans Supabase avant activation en production.

## 1. Formulaires — anti-abus et réponses
- Le point d’entrée public accepte un champ-piège website et renvoie une réponse neutre sans enregistrer les soumissions automatisées qui le remplissent.
- La route calcule une empreinte SHA-256 à partir du formulaire, de l’adresse réseau fournie par la plateforme et de l’agent utilisateur. L’adresse brute n’est pas enregistrée dans la table de limitation.
- La migration 20261224160000 ajoute un compteur atomique par formulaire et empreinte : 5 soumissions par fenêtre de 15 minutes, réponse HTTP 429 et Retry-After.
- Les compteurs sont nettoyés au fil des appels. Une tâche périodique de nettoyage reste recommandée à mesure que le volume augmente.
- Les réponses existantes restent consultables et exportables en CSV. Le tableau présente des répartitions pour les questions à choix sur les 500 réponses les plus récentes ; le total exact est affiché séparément.

## 2. Logique conditionnelle et multi-pages
- Le schéma version 1 reste rétrocompatible et accepte désormais des pages ordonnées, un pageId par question et une condition visibleWhen.
- Opérateurs pris en charge : answered, equals, not_equals, contains.
- Les conditions de questions ne peuvent référencer que des questions précédentes, ce qui évite les dépendances circulaires dans le parcours.
- Le formulaire public affiche les pages applicables, une progression, les boutons précédent/suivant et n’envoie que les réponses visibles.
- Le constructeur permet de créer des pages, de nommer les étapes, d’affecter les questions à une page et de les afficher selon une réponse précédente.
- Les tableaux analytiques de cette première tranche couvrent les réponses à choix. Les filtres avancés, croisements, export complet paginé et segmentation temporelle restent à construire.

## 3. Studio de logos
- Nouveau studio natif : nom, signature, symbole (monogramme, orbite, éclat, cadre), silhouette, typographie et palettes.
- Exports SVG et PNG haute définition.
- Le SVG généré est propre à PACTORA et ne dépend pas d’un générateur SaaS externe.
- Les polices sont référencées par nom ; l’incorporation et la licence des polices devront être vérifiées avant tout export de marque destiné à l’impression.

## 4. Suppression d’arrière-plan
- Le premier outil est un détourage chromatique local : l’utilisateur sélectionne une couleur, puis les pixels similaires reliés au bord sont rendus transparents.
- Export PNG avec canal alpha ; image traitée dans le navigateur.
- Limite explicite : cette méthode convient aux fonds unis. Elle ne remplace pas encore un modèle IA de segmentation pour cheveux, silhouettes complexes ou arrière-plans détaillés.
- Audit de licence : @imgly/background-removal est publié sous AGPL-3.0 ; PACTORA ne l’intègre pas dans ce produit propriétaire sans licence commerciale compatible. Transformers.js est Apache-2.0, mais chaque modèle et ses poids doivent aussi être audités séparément avant intégration.

## 5. Codes-barres
- Le studio conserve l’encodeur Code 39 natif de PACTORA.
- Ajout de Code 128 et EAN-13 via JsBarcode (MIT).
- Ajout de lecture d’images par ZXing Browser (MIT). La lecture utilise les images importées ; les fichiers restent dans le navigateur.
- SVG téléchargeable, dimensions réglables et impression directe via une feuille dédiée. Les feuilles d’étiquettes multi-formats restent à compléter.

## 6. API développeur et webhooks
- Migration des tables de clés, endpoints webhook, livraisons et événements API.
- Les clés sont générées côté serveur, présentées une seule fois et stockées sous forme d’empreinte SHA-256 ; le secret brut n’est pas conservé.
- Permissions définies : documents:read, documents:write, contacts:read, contacts:write, forms:read, forms:write, events:read.
- Création, inventaire et révocation réservés aux propriétaires et administrateurs.
- Fonction SQL d’authentification d’une clé et mise à jour de sa date d’utilisation.
- API REST versionnée `GET /api/v1/forms` : inventaire paginé des formulaires, clé `forms:read`.
- `GET /api/v1/forms/{formId}` : détail d’un formulaire et de son schéma, avec contrôle de l’organisation propriétaire de la clé.
- `GET /api/v1/forms/{formId}/submissions` : réponses paginées, limitées à 100 éléments par appel, journalisées dans `organization_api_events`.
- `GET /api/v1/events` : consultation paginée du journal d’utilisation, réservée aux clés `events:read`.
- `GET /api/v1/documents` et `/documents/{documentId}` : lecture paginée des documents commerciaux et de leurs lignes, réservée à `documents:read`.
- `GET /api/v1/contacts` : lecture paginée des contacts d’organisation, réservée à `contacts:read`.
- `POST /api/v1/contacts` : création atomique d’un contact avec `Idempotency-Key` UUID ; la même clé et le même contenu rejouent la réponse initiale, tandis qu’un contenu différent renvoie `422`.
- Quota par clé : 120 requêtes par fenêtre de 60 secondes, appliqué après authentification ; dépassement `429` avec `Retry-After`.
- Corps de création de contact limité à 16 Ko ; les permissions sont revalidées côté base et le résultat est journalisé sans stocker le secret API.
- Contrat OpenAPI 3.1 publié dans `docs/api/openapi.yaml` ; guide d’intégration dans `docs/api/v1.md`.
- Chaque appel vérifie la clé, son expiration/révocation et la permission demandée dans une fonction SQL transactionnelle ; les appels sont journalisés sans enregistrer le secret. Les réponses API utilisent `401`, `403`, `404`, `400` ou `503` selon le cas.
- Gestion des destinations webhook dans l’espace développeur : URL HTTPS, choix des événements, désactivation et secret affiché une seule fois. Le secret est conservé chiffré AES-256-GCM avec `WEBHOOK_ENCRYPTION_KEY` (base64 de 32 octets) ; son empreinte SHA-256 est également conservée pour l’inventaire et la vérification.\n- Première file durable : la réponse `form.response.created` est inscrite dans la même transaction SQL que la soumission, sans inclure le contenu des réponses (données potentiellement personnelles).
- Événements métier raccordés par la migration `20261224240000_commercial_webhook_events.sql` : `document.created` (après création des lignes et calcul des totaux), `document.issued` (transition brouillon → envoyé), `payment.recorded` (après génération du reçu) et `contract.updated` (création, changement de statut du contrat ou d’une obligation). Les payloads exposent des identifiants, statuts, montants et références nécessaires à l’intégration, sans coordonnées du client, notes privées, lignes détaillées ni contenu des preuves contractuelles.\n- Worker authentifié `GET /api/cron/webhook-deliveries`, protégé par `CRON_SECRET`, qui réclame les tâches avec des verrous SQL, signe les requêtes HMAC et enregistre le résultat. Les destinations sont limitées à HTTPS/443, les redirections sont refusées, le DNS est résolu puis épinglé sur une IP publique, et les plages privées/non routables sont rejetées. Timeout réseau de 12 secondes ; extraits de réponse limités à 2 Ko.\n- Les tentatives suivent une progression différée (5 s, 5 min, 30 min, 2 h, 5 h, 10 h, 10 h) jusqu’à 8 tentatives.\n- La console développeur affiche maintenant les 30 dernières livraisons et le détail des tentatives, avec horodatage, code HTTP, durée et erreur éventuelle.\n- Rejeu manuel ajouté pour une livraison en échec : action réservée aux propriétaires/administrateurs, uniquement si la destination est toujours active. La relance réinitialise le compteur de la nouvelle tentative et incrémente un cycle ; l’historique des cycles précédents reste consultable. La même livraison conserve son identifiant d’événement pour permettre au destinataire de dédupliquer.
- Reste à faire pour les webhooks : planifier le worker selon les capacités du plan d’hébergement (l’endpoint n’est pas encore inscrit dans `vercel.json`) et auditer la protection SSRF en environnement d’intégration avant activation réelle. Les webhooks ne sont donc pas encore déclarés pleinement opérationnels.
- La signature HMAC-SHA256 versionnée existante est documentée dans docs/security/api-signatures.md. Ne jamais exposer les secrets dans les journaux.

## Dépendances et licences auditées
- JsBarcode : MIT, formats Code 128 et EAN-13 documentés dans le dépôt officiel.
- ZXing Browser : MIT, lecture d’images et flux caméra dans les navigateurs compatibles.
- SurveyJS Form Library : moteur de formulaires JSON avec logique conditionnelle et parcours multi-pages ; PACTORA conserve ici son propre schéma et son propre moteur.
- IMG.LY Background Removal : AGPL-3.0 ; non intégré.
- Transformers.js : Apache-2.0 ; le modèle de segmentation doit faire l’objet d’un audit de licence distinct.

## État d’exploitation
Les migrations suivantes sont à appliquer avant d’activer les fonctions dépendantes de la base :
- 20261224160000_forms_rate_limits_and_developer_api.sql
- 20261224170000_developer_api_key_functions.sql\n- 20261224180000_form_conditional_submission_validation.sql\n- 20261224190001_developer_api_forms_read.sql\n- 20261224200000_webhook_delivery_engine.sql\n- 20261224210000_webhook_endpoint_management.sql\n- 20261224220000_webhook_delivery_history.sql
- 20261224230000_webhook_manual_replay.sql
- 20261224240000_commercial_webhook_events.sql
- 20261224250001_developer_api_form_resources.sql
- 20261224260000_developer_api_event_log.sql
- 20261224270000_developer_api_event_pagination.sql
- 20261224280001_developer_api_commercial_reads.sql

Variables serveur requises pour le moteur webhook : `CRON_SECRET` et `WEBHOOK_ENCRYPTION_KEY` (base64 d’une clé aléatoire de 32 octets). Ne jamais exposer ces variables au navigateur. Le worker doit être invoqué périodiquement avec `Authorization: Bearer <CRON_SECRET>` ; sa planification dépend du plan d’hébergement. Tant qu’elle n’est pas configurée, les événements restent en attente.\n\nAucun déploiement n’est effectué par cette livraison. Les tests automatisés et le build n’ont pas été exécutés dans ce cycle. Vérifier la compilation, les types, les tests unitaires et l’intégration Supabase avant toute mise en production.