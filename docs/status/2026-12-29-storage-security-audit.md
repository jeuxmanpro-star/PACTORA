# PACTORA — audit Storage et fonctions privilégiées

Date : 29 décembre 2026  
Projet contrôlé : `pactora-dev` (`iuwnpzmosyoeixdtlbae`, région `eu-west-1`)  
Branche applicative observée : `main`, HEAD `8cb23b8a0d967cc0c433fd7e7fb187f4401b9889`.

> Audit en lecture seule. Aucun bucket, privilège, policy, paramètre Auth ou schéma n'a été modifié. Ce contrôle ne vaut pas audit d'intrusion ni validation de production.

## 1. Tables et Storage — état observé

Une requête de catalogue sur le projet de développement a relevé :

- **0 table du schéma `public` sans RLS activé** parmi les tables contrôlées ;
- **7 buckets Storage, tous privés** ;
- **23 policies** sur `storage.objects`.

| Bucket | Public | Limite | Types autorisés |
|---|---:|---:|---|
| `organization-brand-assets` | non | 8 MiB | PNG, JPEG, WebP, PDF, JSON |
| `organization-generated-documents` | non | 20 MiB | PDF |
| `pactora-expense-evidence` | non | 6 MiB | JPEG, PNG, WebP, PDF |
| `pactora-marketplace-pacts` | non | 50 MiB | format PACTORA, ZIP |
| `pactora-personal-documents` | non | 50 MiB | PDF, images, DOCX, XLSX, PPTX, texte |
| `pactora-private-documents` | non | 50 MiB | images, format PACTORA, texte, DOCX, XLSX, PPTX, PDF |
| `pactora-private-stamps` | non | 5 MiB | PNG, JPEG, WebP |

Le caractère privé est cohérent avec le stockage de documents d'entreprise et de pièces justificatives. Supabase précise que les buckets privés soumettent les téléchargements aux policies RLS, tandis que les URL signées accordent un accès temporaire jusqu'à leur expiration : https://supabase.com/docs/guides/storage/security/access-control et https://supabase.com/docs/guides/storage/buckets/fundamentals.

### Policies observées

Les règles couvrent notamment :
- lecture des documents d'organisation par les membres actifs ;
- écriture et suppression de documents par les rôles habilités ;
- séparation des documents personnels par propriétaire ;
- lecture de paquets Marketplace publiés selon leur modèle de prix et les droits d'achat ;
- pièces justificatives liées à une dépense existante ;
- pièces jointes aux appels d'offres fournisseurs via invitation temporaire ;
- accès aux tampons privés selon l'appartenance à l'organisation.

**Point d'attention :** la policy d'upload fournisseur autorise le rôle `anon` sur le bucket privé des documents, mais uniquement si `can_upload_supplier_rfq_object(path)` confirme l'existence d'un ticket non consommé et non expiré pour ce chemin exact. Ce mécanisme est cohérent avec un portail fournisseur sans compte ; il doit rester couvert par des tests négatifs (mauvais jeton, chemin altéré, ticket expiré, ticket déjà consommé, objet absent).

## 2. Fonctions SECURITY DEFINER — interprétation des alertes

L'Advisor Supabase remonte 31 fonctions `SECURITY DEFINER` exécutables par `anon` et 162 exécutables par `authenticated`. Ce sont des alertes de surface d'exposition, pas la preuve que chacune divulgue des données. Supabase recommande de préférer `SECURITY INVOKER`, et, lorsqu'un `SECURITY DEFINER` est nécessaire, de fixer un `search_path`, de qualifier les objets et de vérifier les autorisations dans le corps de la fonction : https://supabase.com/docs/guides/database/functions.

### Échantillon de fonctions vérifiées en lecture seule

- `api_v1_begin_idempotent_request` : `search_path = ''`, vérifie le format des empreintes, la clé API non révoquée/non expirée et le scope demandé avant de réserver une opération idempotente.
- `api_v1_create_business_contact` : `search_path = ''`, vérifie la clé API, le scope `contacts:write`, puis revalide que le propriétaire de la clé conserve un rôle de gestion actif dans l'organisation.
- `can_upload_supplier_rfq_object` : `search_path = pg_catalog, public`, ne retourne vrai que si un ticket correspondant au chemin existe, n'est pas consommé et n'a pas expiré.
- `create_supplier_rfq_attachment_ticket` : vérifie l'empreinte du jeton d'invitation, les types MIME autorisés, le nom et une taille maximale de 20 MiB ; crée un chemin aléatoire et un ticket de 15 minutes.
- `finalize_supplier_rfq_attachment` : revalide l'invitation et le ticket, vérifie la présence de l'objet dans Storage, enregistre la pièce jointe et consomme le ticket.

Cet échantillon ne couvre pas les 193 fonctions signalées. Il ne permet donc pas de déclarer l'ensemble des fonctions sûr. **Ne pas appliquer de REVOKE global** : les RPC d'API à clé secrète et les portails d'invitation ont besoin d'un accès anonyme contrôlé. Il faut examiner les 31 fonctions anon et les fonctions authenticated par familles, avec tests d'accès inter-tenant et cas négatifs, puis restreindre seulement les fonctions qui ne sont pas des points d'entrée voulus.

## 3. Authentification

L'Advisor indique que la protection contre les mots de passe compromis est désactivée. Supabase utilise le service Pwned Passwords de HaveIBeenPwned pour refuser des mots de passe connus comme compromis ; la documentation indique que cette option est disponible sur Pro et au-dessus : https://supabase.com/docs/guides/auth/password-security.

Action : vérifier le plan et activer cette protection dans les paramètres Auth du projet de production (et du projet de développement si disponible). Aucun réglage Auth n'a été changé pendant cet audit.

## 4. Suites de travail prioritaires

1. Écrire/valider des tests de régression Storage : lecture inter-organisation, upload avec chemin falsifié, accès après révocation d'adhésion, accès personnel par un autre utilisateur, URL signée expirée.
2. Parcourir les 31 RPC anon et les 162 RPC authenticated par lots fonctionnels ; vérifier propriétaire, rôle, scope, jetons, expiration, révocation, limites d'entrée et search_path.
3. Vérifier les politiques UPDATE/UPSERT là où l'application utilise réellement `upsert` ; Storage exige les privilèges adaptés à l'opération.
4. Activer la protection des mots de passe compromis après confirmation du plan.
5. Refaire le même audit sur le futur projet Supabase de production avant toute donnée client.

## 5. Références

- Supabase Storage access control : https://supabase.com/docs/guides/storage/security/access-control
- Supabase Storage buckets : https://supabase.com/docs/guides/storage/buckets/fundamentals
- Supabase database functions : https://supabase.com/docs/guides/database/functions
- Supabase password security : https://supabase.com/docs/guides/auth/password-security

## 6. Limites

- Les constats proviennent du projet de développement uniquement.
- L'état RLS des tables publiques ne prouve pas à lui seul que chaque policy est correcte.
- Les policies Storage ont été inventoriées et lues, mais pas testées avec des identités de plusieurs organisations.
- Les alertes SECURITY DEFINER restent partiellement auditées.
- Aucune configuration de production n'a été créée ou modifiée.


## 7. Inventaire complémentaire des fonctions privilégiées — 13:52 UTC

Une seconde requête de catalogue a examiné les ACL effectives et les paramètres de fonctions, en distinguant les droits accordés à `anon`, `authenticated` et `PUBLIC`.

### Résultats vérifiés

| Contrôle | Résultat |
|---|---:|
| Fonctions `SECURITY DEFINER` dans `public` | 303 |
| Exécutables par `anon` | 31 |
| Exécutables par `authenticated` | 162 |
| Fonctions exposées à l'un de ces rôles avec `search_path` fixé | 193 / 193 |
| Fonctions exposées sans `search_path` fixé | 0 / 193 |
| Fonctions `SECURITY DEFINER` exécutables par `PUBLIC` | 0 |

Les 31 fonctions `anon` possèdent toutes un `search_path` fixé. Les 162 fonctions accessibles à `authenticated` possèdent également toutes un `search_path` fixé. L'analyse des ACL via `aclexplode` confirme zéro droit EXECUTE accordé au pseudo-rôle PostgreSQL `PUBLIC` pour les fonctions SECURITY DEFINER contrôlées. Les rôles `anon` et `authenticated` ont des attributions explicites.

### Familles des points d'entrée anonymes

- API organisationnelle avec clé API et scopes : 11 RPC `api_v1_*`, plus `authenticate_organization_api_key`.
- Formulaires publics : lecture du formulaire et résultats agrégés.
- Signature publique : lecture d'une demande, délégation, enregistrement de signature, preuve de localisation et image.
- Portail fournisseur par invitation : lecture RFQ, pièces jointes/messages, dépôt et révision d'offre, ticket d'upload, finalisation de pièce jointe.
- Partage de reçus : consultation et version PDF via jeton de partage.

### Interprétation corrigée

L'exposition à `anon` de ces 31 fonctions est intentionnelle pour des parcours sans compte (API à clé, formulaires, signature, invitations fournisseurs et liens de reçus). Elle ne doit pas être assimilée à un accès anonyme sans contrôle : les fonctions utilisent des clés, empreintes de jetons, invitations ou liens temporaires. L'inventaire des ACL ne prouve cependant pas à lui seul que chaque contrôle métier est exempt de défaut.

Le constat prioritaire de ce lot est donc positif : **aucune fonction SECURITY DEFINER contrôlée et exécutable par les rôles API ne manque de search_path fixé, et aucune n'accorde EXECUTE à PUBLIC**. La prochaine étape utile est une revue logique complète des 31 points d'entrée anonymes, avec tests d'abus des jetons, de révocation, d'expiration, de limites et d'accès croisé entre organisations, puis une revue par lots des 162 fonctions authentifiées.

Cette lecture suit la recommandation Supabase : préférer `SECURITY INVOKER`, et pour les fonctions `SECURITY DEFINER` fixer `search_path`, vérifier l'autorisation dans le corps et limiter EXECUTE aux rôles nécessaires : https://supabase.com/docs/guides/database/functions et https://supabase.com/docs/guides/api/securing-your-api.


## 8. SIGN — séparation des mutations publiques et du serveur de confiance

### Risque identifié

La page de signature publique utilisait un RPC `SECURITY DEFINER` directement exécutable par `anon` et `authenticated` pour enregistrer une signature manuscrite. Le serveur Next.js téléversait bien le PNG et calculait son SHA-256, mais l'API PostgREST exposait aussi directement la mutation SQL. Un appel direct pouvait donc contourner la validation et l'archivage de l'image effectués par l'action serveur.

Ce n'était pas une preuve de compromission de jeton : le jeton de signature reste un secret porteur. C'était une frontière d'exécution trop large qui permettait de contourner le pipeline de preuve prévu par l'application.

### Correction préparée sur `main`

- `record_public_signature_with_image(...)` n'est désormais exécutable que par `service_role`.
- Les helpers de mutation de signature (`record_public_signature` et `record_public_signature_with_optional_location`) ne sont plus exécutables par `anon` ni `authenticated`. L'exception fonctionnelle est `record_public_signature_location` : cette RPC LOCUS distincte reste accessible aux rôles API avec un jeton de signature valide et un consentement explicite.
- L'action serveur `submitPublicSignatureAction` appelle maintenant le RPC via le client Supabase admin, après validation du jeton, du nom, du consentement, des dimensions et de la taille du PNG, puis son archivage privé et le calcul de son empreinte SHA-256.
- Les lectures publiques du lien de signature et de l'aperçu du PDF restent séparées et accessibles par leurs RPC dédiés.
- Le test d'intégration `signature-evidence.sql` vérifie que les rôles API ne peuvent pas appeler les mutations de signature réservées au serveur, que `service_role` conserve le droit nécessaire, que la RPC LOCUS de capture consentie reste accessible, et que la barrière d'aperçu du PDF continue de bloquer une signature prématurée.

Migration ajoutée : `supabase/migrations/20261229150000_lock_public_signature_mutations_to_server.sql`.

### Validation et limites

La migration est enregistrée dans GitHub mais **n'a pas été appliquée au projet Supabase**. Elle doit passer dans le pipeline CI et être appliquée à l'environnement de développement avant de pouvoir déclarer le parcours opérationnel. Aucun déploiement de production n'a été effectué.

Cette correction suit le modèle de privilèges minimaux recommandé par Supabase : révoquer `EXECUTE` à `PUBLIC`, `anon` et `authenticated`, puis ne l'accorder qu'au rôle qui en a réellement besoin : https://supabase.com/docs/guides/database/functions et https://supabase.com/docs/guides/api/securing-your-api.


## 9. Portail fournisseur public — limitation des lectures par invitation

### Risque identifié

Les RPC de consultation du portail fournisseur (`resolve_supplier_rfq_invitation`, `list_supplier_rfq_messages_by_invitation`, `list_supplier_rfq_attachments_by_invitation`) acceptaient un jeton valide mais ne partageaient aucun quota de lecture. Les mutations de messages, révisions de devis et tickets de pièces jointes disposaient déjà de quotas en base, mais les lectures répétées pouvaient toujours amplifier les accès et le coût de requêtes par un lien porteur.

### Correction ajoutée sur `main`

- Ajout d'un compteur par invitation, avec fenêtre glissante fixe d'une heure.
- Quota commun de 120 lectures par heure, partagé entre la résolution du RFQ, la liste des messages et la liste des pièces jointes.
- Le quota est appliqué à l'intérieur des RPC `SECURITY DEFINER`, pas seulement dans les routes HTTP ; un appel direct PostgREST ne peut donc pas l'ignorer.
- Le compteur est atomique grâce au verrouillage de la ligne d'invitation (`FOR UPDATE`).
- Après dépassement, la résolution retourne `null` et les listes retournent un tableau vide ; aucune donnée supplémentaire n'est renvoyée.
- La fonction utilitaire de quota est privée : aucun droit `EXECUTE` n'est accordé à `PUBLIC`, `anon` ou `authenticated`.

Le test PostgreSQL consomme 120 lectures, vérifie le blocage de la 121e, puis vérifie que les deux RPC de listes ne permettent pas de contourner le quota commun.

Migration : `supabase/migrations/20261229160000_supplier_rfq_portal_read_rate_limit.sql`.

### Validation

Migration et test sont enregistrés dans GitHub. Ils doivent encore passer le workflow CI avant d'être déclarés validés. Aucun SQL n'a été appliqué au projet Supabase distant.


## 10. Suivi CI et état des contrôles Supabase — 29 décembre 2026

### Séparation SIGN / LOCUS clarifiée

La migration corrective `supabase/migrations/20261229170000_restore_locus_capture_rpc_grants.sql` restaure explicitement `EXECUTE` sur `record_public_signature_location(text,text,numeric,numeric,numeric,timestamp with time zone)` pour `anon`, `authenticated` et `service_role`. Cette fonction reste le point d'entrée LOCUS public, limité par le jeton porteur et le consentement explicite. Elle ne doit pas être confondue avec les RPC qui enregistrent la signature manuscrite et qui restent réservées au serveur.

La migration et les assertions ont été corrigées après un premier échec CI. Un autre échec du même run venait du test qui lisait directement `public.signature_location_evidence` sous `service_role`. Ce rôle n'a volontairement pas de lecture directe du registre privé : le test réinitialise désormais le rôle vers le propriétaire de la base pour inspecter l'état, puis repasse sous `service_role` pour exécuter la mutation valide. Il ne faut pas élargir les droits de lecture du registre pour satisfaire le test.

### Snapshot des contrôles de la plateforme

Lecture seule des contrôles du projet de développement `pactora-dev` (`iuwnpzmosyoeixdtlbae`), le 29 décembre 2026 :

- Aucun finding critique signalé.
- 31 fonctions `SECURITY DEFINER` exécutables par `anon` et 162 exécutables par `authenticated` sont signalées comme avertissements par le linter Supabase.
- Ces comptes ne prouvent pas à eux seuls une vulnérabilité : plusieurs RPC sont des API publiques intentionnelles protégées par jeton (API organisationnelle, formulaires publics, signature, portail fournisseur) ou des RPC authentifiées qui doivent vérifier l'adhésion et le rôle dans leur corps. Ne pas révoquer en masse sans analyse fonctionnelle et tests d'accès inter-organisations.
- La protection contre les mots de passe compromis (Have I Been Pwned) est désactivée sur ce projet de développement.
- Aucun avertissement de performance ni de santé n'a été renvoyé par les contrôles de la plateforme lors de cette lecture.

La protection contre les mots de passe compromis est un réglage Auth de la plateforme, pas une migration SQL. Supabase indique qu'elle est disponible à partir du plan Pro : https://supabase.com/docs/guides/auth/password-security. Elle doit être activée et vérifiée sur le projet de production avant ouverture des inscriptions, avec confirmation d'e-mail, durée courte des OTP et SMTP personnalisé selon la checklist de production : https://supabase.com/docs/guides/security/production-checklist.

### Validation CI

Le workflow `52539884057` a confirmé le job Supabase Auth/RLS/Storage, mais le job qualité a échoué sur l'assertion de lecture directe du registre privé décrite ci-dessus ; le job navigateur a aussi révélé des contrastes insuffisants sur la démo en mode sombre. Les corrections correspondantes sont sur `main`. Le nouveau workflow associé au HEAD doit terminer avant que la phase soit déclarée verte.

Aucune migration distante n'a été appliquée et aucun projet Supabase de production n'a été créé.


## 11. Tables RLS sans politique — contrôle d'exposition réel (29 décembre 2026)

Le Security Advisor remonte 37 tables publiques avec RLS activé et sans politique. Ce signal est informatif : il faut vérifier que les rôles API ne disposent d'aucun privilège de table, sinon l'absence de politique n'est pas une preuve suffisante d'isolation.

Une requête catalogue en lecture seule sur `pactora-dev` a examiné les 37 tables et les privilèges effectifs de `anon`, `authenticated` et `service_role` :

- 37/37 n'accordent aucun privilège de table à `anon`.
- 37/37 n'accordent aucun privilège de table à `authenticated`.
- Aucun accès indirect par `PUBLIC` n'est apparu : `has_table_privilege` évalue les privilèges effectifs hérités, pas seulement les grants directs.
- Plusieurs tables sont réservées à `service_role` ; quatre tables du portail fournisseur ne donnent même pas de privilège direct à `service_role`, ce qui évite de transformer le rôle serveur général en accès direct à ces registres.

Le test de non-régression `scripts/db-integration/rls-no-policy-access.sql` est bien exécuté par `scripts/test-database.sh`. Il échoue si une table publique avec RLS et sans politique obtient un privilège client, y compris `TRUNCATE`, `REFERENCES` ou `TRIGGER`. Il s'appuie sur `has_table_privilege`, ce qui couvre aussi les droits hérités de `PUBLIC`.

Ce contrôle valide l'absence d'accès direct aux tables, pas la sécurité de toutes les fonctions `SECURITY DEFINER` qui peuvent lire ou modifier ces tables. Les corps des RPC exposées doivent continuer à être audités séparément et à vérifier leur jeton, leur portée organisationnelle et leur autorisation.

Références de méthode : [Supabase Production Security Checklist](https://supabase.com/docs/guides/security/production-checklist) et [OWASP Multi-Tenant Security Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html).

### Validation

Contrôle catalogue effectué en lecture seule le 29 décembre 2026. Aucun grant, aucune politique et aucune migration distante n'a été modifié pendant cette vérification.


## 12. Snapshot Supabase actualisé — 29 décembre 2026, 19:10 UTC

Lecture seule du projet de développement `pactora-dev` (`iuwnpzmosyoeixdtlbae`). Ce relevé remplace les nombres antérieurs de la section 10 ; il ne constitue pas un audit de production.

- **165/165 tables publiques** ont RLS activé.
- Les 7 buckets Storage sont privés ; aucun bucket n'est public.
- Les 193 politiques publiques comprennent 81 politiques utilisant `auth.uid()` ; aucune de ces 81 ne l'évalue sans wrapper scalaire `SELECT`.
- Aucune fonction `SECURITY DEFINER` accessible à `anon` ou `authenticated` n'est dépourvue de `search_path` fixé.
- Le linter signale 27 fonctions `SECURITY DEFINER` exécutables par `anon` et 158 par `authenticated`. Ces avertissements exigent une revue fonctionnelle ; ils ne justifient pas une révocation en masse.
- Le contrôle ciblé confirme notamment que les formulaires publics doivent être publiés, que les résultats ne sont exposés que lorsque `publicResults=true`, et que les tickets d'upload fournisseur sont consommables une fois et expirent.
- Aucun finding critique, aucun avertissement Performance et aucun avertissement Health n'ont été retournés par les contrôles Supabase.
- Un avertissement Auth demeure : la protection contre les mots de passe compromis est désactivée. Ce réglage doit être activé et testé sur le projet de production avant l'ouverture des inscriptions.

Le test `scripts/db-integration/rls-initplan-performance.sql` couvre déjà les wrappers de `auth.uid()` et `current_setting()` afin d'empêcher leur régression vers une évaluation par ligne. Le test `scripts/db-integration/rls-no-policy-access.sql` protège les tables RLS sans politique contre les grants clients.

Les 27 RPC anonymes sont des points d'entrée intentionnels à jeton, de portail, de formulaire, de signature ou de partage de reçu ; chacune doit conserver ses contrôles de jeton, d'expiration, de portée et de débit. Les 158 RPC authentifiées doivent continuer à vérifier les droits métier et l'appartenance à l'organisation dans leur corps.

Références : [Supabase RLS performance](https://supabase.com/docs/guides/database/postgres/row-level-security) ; [Supabase leaked password protection](https://supabase.com/docs/guides/auth/password-security).
