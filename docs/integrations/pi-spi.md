# Connecteur PI-SPI — PACTORA

## Périmètre implémenté

Le premier adaptateur cible exclusivement l'environnement sandbox officiel de la BCEAO :

- OAuth 2.0 client credentials avec les scopes de lecture `piz/compte.read` et `piz/paiement.read`.
- Authentification TLS mutuelle avec certificat client et clé privée, validation TLS toujours activée.
- En-tête `X-API-Key` fourni par le participant.
- Liste des comptes `GET /piz/v1/comptes`, détail et solde `GET /piz/v1/comptes/{numero}`.
- Liste paginée des paiements émis `GET /piz/v1/paiements`, filtrable par statut, date, page et taille.
- Cache du jeton OAuth2 en mémoire de processus, délais d'attente, réponses bornées et erreurs assainies.
- Validation stricte des dates et identifiants ; les montants restent des chaînes pour préserver la précision.

## Connexion par organisation

L'API interne est `/api/organizations/{organizationId}/bank-connections/pi-spi` :

- `GET` : renvoie uniquement le statut, le fournisseur, l'environnement et les dates.
- `POST` : vérifie les identifiants auprès de la sandbox, puis les enregistre chiffrés.
- `DELETE` : supprime la connexion et les secrets associés.
- `GET /accounts` : relit les comptes auprès du participant avec les identifiants déchiffrés uniquement en mémoire serveur.
- `GET /payments` : relit les paiements émis, avec filtres de statut, date et pagination.

Seuls les membres actifs ayant le rôle `owner` ou `admin` peuvent gérer cette connexion. Les données sensibles sont chiffrées côté serveur en AES-256-GCM avec IV aléatoire de 96 bits et données associées liées à l'organisation. Le chiffrement authentifié détecte toute modification du ciphertext et empêche de déplacer un blob chiffré vers une autre organisation. La table de coffre a RLS activé et des politiques limitées aux propriétaires et administrateurs actifs. Les privilèges SQL de lecture sont accordés uniquement sur les colonnes de métadonnées ; le ciphertext, l'IV et le tag d'authentification ne sont pas sélectionnables par les clients. Le serveur applicatif lit le ciphertext au moyen de son client Supabase server-only, qui ajoute un en-tête secret absent du navigateur. Les politiques RLS exigent cet en-tête et un rôle owner/admin actif ; les appels directs depuis le navigateur ne peuvent ni lire ni modifier la table. Les certificats, clés privées, secrets client et API keys ne sont jamais retournés au navigateur.

## Configuration Vercel obligatoire

Créer deux variables serveur secrètes dans les environnements Vercel qui exécutent cette API : `PI_SPI_CREDENTIALS_ENCRYPTION_KEY`, qui contient 32 octets aléatoires encodés en Base64 (44 caractères avec remplissage standard), et `PI_SPI_RPC_SERVER_PROOF`, qui contient un jeton aléatoire Base64URL (43 caractères). Génération locale :

```bash
openssl rand -base64 32
```

Ne jamais utiliser de variable `NEXT_PUBLIC_*`, ne pas committer ces secrets et ne pas les partager dans un message. Si la clé de chiffrement est absente, l'API refuse d'enregistrer les identifiants. Si le proof serveur est absent, les politiques RLS bloquent toute lecture ou modification du coffre.

## Paramètres et prérequis du participant

Le participant homologué fournit `clientId`, `clientSecret`, `apiKey`, certificat client PEM et clé privée PEM correspondante. La connexion vérifie d'abord l'accès aux comptes de la sandbox. Les identifiants de test ne doivent pas être réutilisés en production.

Au Burkina Faso, la liste BCEAO mise à jour le 15 décembre 2026 cite cinq API Business homologuées : ECOBANK, ORABANK, FCPB, KERRY PAYMENTS et BAOBAB. L'entreprise doit demander l'accès et les identifiants directement à son établissement participant ; la BCEAO ne distribue pas directement les credentials aux entreprises.

## Alias et encaissement de factures

L'adaptateur demande les scopes OAuth2 au cas par cas afin qu'un accès lecture des comptes ne dépende pas des droits d'écriture :

- Alias : `piz/alias.read`, `piz/alias.write`, `piz/alias.delete`.
- Recherche d'identité : `piz/enrolement_alias.read`.
- Demandes de paiement : `piz/demande_paiement.read`, `piz/demande_paiement.write`.

PACTORA permet de lister les alias d'un compte, créer un SHID ou MCOD, supprimer un alias et rechercher un alias SHID pour afficher le nom et le pays du titulaire. La suppression d'un SHID est définitive ; l'interface exige une confirmation explicite.

Pour encaisser une facture à distance, PACTORA crée une demande de paiement PI-SPI de catégorie `401` avec référence de document `CINV`, montant en XOF et date limite future. Les deux alias transmis au parcours RTP doivent être des SHID au format UUID. Le bénéficiaire doit être un SHID actif rattaché à un compte ouvert de l'organisation ; un alias MCOD peut être géré dans PACTORA, mais n'est pas accepté dans le champ `payeAlias` de ce parcours. Le champ `confirmation` est toujours fixé à `true` : le participant recherche d'abord l'identité du payeur et retourne un état `INITIE`. PACTORA affiche alors le nom et le pays, puis exige une décision explicite du responsable avant d'envoyer la demande au payeur. La décision de confirmer ou d'annuler est définitive. Le délai accordé à l'organisation pour confirmer ou annuler cette pré-validation est de 24 heures selon la documentation PI-SPI. Il est distinct du délai de réponse accordé au payeur : lorsque `dateLimiteReponse` n'est pas fourni (cas actuel), la documentation PI-SPI indique une valeur par défaut de 90 jours à compter de la demande. L'échéance `dateLimitePaiement` de la facture est, elle, toujours renseignée.

Les demandes créées et les paiements sortants peuvent être consultés via l'API Business. Les montants PI-SPI sont traités comme des montants XOF entiers ; aucune conversion en sous-unité n'est appliquée.

## Vérification manuelle d'un paiement reçu

Quand le payeur affirme avoir payé mais que la notification n'est pas arrivée, PACTORA peut vérifier le statut par l'API Business :

1. Le serveur recharge la demande avec `GET /demandes-paiements/{txId}` et le scope `piz/demande_paiement.read`.
2. Il extrait lui-même le `end2endId` retourné par PI-SPI. Le navigateur ne peut pas imposer un identifiant de transaction arbitraire.
3. Le serveur appelle `GET /paiements/{end2endId}/statuts` avec le scope `piz/paiement.read`.
4. L'interface affiche le statut confirmé : `IRREVOCABLE` signifie paiement final, `REJETE` signifie échec ; `INITIE` et `ENVOYE` restent des états d'attente. La documentation PI-SPI précise que le résultat de cette vérification doit être final (`IRREVOCABLE` ou `REJETE`), que les transferts de plus de 90 jours ne doivent pas être vérifiés par ce parcours et que la réponse est garantie à partir de 20 secondes après l'envoi.

La route interne est `POST /payment-requests/{txId}/verify`, protégée par l'authentification et le rôle owner/admin de l'organisation. Les réponses sont privées et non mises en cache. Si PI-SPI n'a pas encore communiqué l'identifiant de bout en bout, l'interface demande de réessayer plus tard. Pour les demandes créées depuis une facture PACTORA, la vérification est reliée au registre commercial :
- Avant l'appel PI-SPI, PACTORA réserve le montant demandé sur une facture XOF réellement émise et vérifie le solde disponible après avoirs, encaissements, remboursements et autres demandes en attente.
- Le lien persiste l'organisation, la facture, le montant, les alias et le txId PI-SPI.
- Avant comptabilisation, le serveur compare la référence de facture, le montant, l'alias payeur et l'alias bénéficiaire retournés par PI-SPI au lien enregistré.
- Seul le statut final `IRREVOCABLE` déclenche la RPC serveur qui crée un `sales_payment`. L'insertion génère dans la même transaction le reçu immuable et l'écriture comptable automatique. Une clé unique lie chaque demande à au plus un encaissement ; les vérifications répétées sont idempotentes.
- Les demandes rejetées ou annulées libèrent leur réservation. Les demandes en attente continuent à réserver le montant afin d'éviter plusieurs demandes concurrentes dépassant la créance.
- Les fonctions de rapprochement exigent le même en-tête de preuve serveur privé que le coffre PI-SPI ; aucun droit d'écriture direct n'est accordé au navigateur.

## Limites explicites

La liste des comptes et leur solde ne constituent pas un relevé bancaire exhaustif. La liste `GET /paiements` couvre les paiements émis par le client business et ne doit pas être présentée comme l'historique complet des crédits entrants ou de tous les mouvements. Les relevés complets restent importés par les flux CSV, OFX/QFX, MT940, CAMT.053 ou PDF déjà présents dans la trésorerie. Aucun paiement ne doit être comptabilisé avant confirmation de son statut final, déduplication idempotente et rapprochement avec la source.

Le QR code PI-SPI est réservé aux paiements au point de présence physique ; les paiements à distance utilisent le parcours de demande de paiement (RTP).

## Mise en production

La documentation BCEAO indique que les entreprises doivent obtenir les credentials et certificats auprès d'un participant homologué. La sandbox utilise de l'argent fictif. Le passage en production exige les paramètres de production, certificats, autorisations de scopes et validations propres au participant. Aucun endpoint de production n'est deviné ou activé par ce premier client.
