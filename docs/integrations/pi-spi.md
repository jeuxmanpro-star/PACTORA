# Connecteur PI-SPI — PACTORA

## Périmètre implémenté

Le premier adaptateur est volontairement limité à l'environnement sandbox officiel de la BCEAO :

- OAuth 2.0 client credentials avec les scopes de lecture `piz/compte.read` et `piz/paiement.read`.
- Authentification TLS mutuelle avec certificat client et clé privée.
- En-tête `X-API-Key` pour l'identification et la limitation de débit.
- Liste des comptes `GET /piz/v1/comptes`.
- Détail et solde `GET /piz/v1/comptes/{numero}`.
- Liste paginée des paiements émis `GET /piz/v1/paiements`, filtrable par statut, date, page et taille de page.
- Cache du jeton OAuth2 en mémoire de processus, avec renouvellement anticipé.
- Délais d'attente, limite de taille des réponses, validation stricte des données et erreurs assainies.
- Les soldes du fournisseur restent des chaînes : aucune conversion monétaire flottante.

## Paramètres requis

Les identifiants sont fournis par le participant financier homologué et ne doivent jamais être intégrés au code source ou au navigateur :

- `clientId`, `clientSecret`
- `apiKey`
- certificat client PEM
- clé privée PEM correspondante

Le client ne désactive jamais la validation TLS. Les credentials et certificats sandbox ne doivent pas être réutilisés en production.

## Limites explicites

La liste et le solde des comptes ne sont pas un relevé exhaustif des mouvements. La liste `GET /paiements` est documentée comme la liste des paiements émis par le client business ; elle ne doit pas être présentée comme l'historique complet des crédits entrants ou du compte. Les transferts intra-comptes et demandes de paiement sont des flux distincts, accessibles selon les scopes accordés par le participant. PACTORA ne doit importer aucun paiement ou mouvement en comptabilité sans récupérer son statut final, appliquer l'idempotence et le rapprocher de la source.

Le QR code PI-SPI est réservé aux paiements au point de présence physique. Pour les paiements à distance, la documentation PI-SPI impose le parcours de demande de paiement (RTP).

## Mise en production

La documentation BCEAO indique que les entreprises doivent obtenir les credentials et certificats auprès d'un participant homologué. La sandbox utilise de l'argent fictif. Le passage en production exige les paramètres de production fournis par le participant, les certificats appropriés, les autorisations de scopes et la validation de conformité requise. Aucun endpoint de production n'est deviné ou activé par ce premier client.
