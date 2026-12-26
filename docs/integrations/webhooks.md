# Webhooks sortants PACTORA

Les webhooks transmettent les événements métier d'une organisation à ses applications externes. La livraison est asynchrone : l'action métier et l'ajout à la file transactionnelle sont validés ensemble dans PostgreSQL, puis un worker envoie le JSON en HTTPS.

## Événements disponibles

| Événement | Déclencheur |
| --- | --- |
| `form.response.created` | Une personne soumet un formulaire |
| `document.created` | Un document commercial est créé |
| `document.issued` | Un document passe de brouillon à émis |
| `payment.recorded` | Un encaissement est enregistré |
| `contract.updated` | Un contrat ou une obligation change d'état |

Les données transmises sont volontairement limitées : pas de coordonnées de clients, de notes internes ni de lignes détaillées de documents.

## Création et secret

Dans **Développeur → Webhooks**, un propriétaire ou administrateur enregistre une URL HTTPS et choisit les événements. PACTORA génère un secret `pwhsec_…` affiché une seule fois. Il faut le conserver dans le coffre de secrets de l'application destinataire.

Le secret est chiffré côté serveur avec AES-256-GCM. La variable Vercel `WEBHOOK_ENCRYPTION_KEY` doit contenir 32 octets aléatoires encodés en Base64 :

```bash
openssl rand -base64 32
```

La variable `CRON_SECRET` protège le worker de livraison. Elle doit être aléatoire, contenir au moins 16 caractères et rester strictement côté serveur. Ne jamais utiliser de variable `NEXT_PUBLIC_*` pour ces secrets.

## Format HTTP et vérification

Chaque livraison est un `POST` HTTPS avec un corps JSON et les en-têtes suivants :

- `content-type: application/json`
- `x-pactora-delivery` : identifiant unique de livraison ;
- `x-pactora-event-id` : identifiant de l'événement, partagé entre les destinations ;
- `x-pactora-event` : type d'événement ;
- `x-pactora-signature` : signature versionnée HMAC-SHA256.

La signature est calculée sur le corps exact, non transformé :

```text
t=<timestamp_unix>,v1=<hex_hmac_sha256>
HMAC(secret, "<timestamp_unix>." + raw_http_body)
```

Le destinataire doit :
1. Lire le corps brut avant de parser le JSON.
2. Vérifier le HMAC en temps constant.
3. Refuser un horodatage distant de plus de cinq minutes.
4. Dédupliquer `x-pactora-delivery` dans un stockage durable avant d'exécuter l'effet métier.
5. Répondre avec un code HTTP 2xx après acceptation durable.

Le destinataire ne doit pas considérer un événement comme traité uniquement parce que la signature est valide : la déduplication reste indispensable en cas de nouvelle tentative réseau.

## Livraison, tentatives et relance

Le worker réclame au plus dix livraisons par exécution, utilise des leases PostgreSQL, ne suit pas les redirections et refuse les destinations non publiques afin de limiter les risques SSRF. Chaque tentative est historisée. Les erreurs temporaires sont réessayées avec temporisation ; après huit tentatives, la livraison passe en échec et un administrateur peut la relancer depuis l'historique.

Le worker est déclaré dans `vercel.json` avec une exécution toutes les quinze minutes via Vercel Schedules. Ce rythme fonctionne aussi sur Hobby, dont la fenêtre de planification est de quinze minutes ; la livraison n'est donc pas instantanée. Les plans Pro et Enterprise permettent des fenêtres plus courtes. Les schedules peuvent être retardés ou rejoués : les leases, les états SQL et la déduplication côté destinataire sont nécessaires.

## Configuration avant activation

Dans les environnements Vercel qui hébergent le worker, configurer :

- `CRON_SECRET`
- `WEBHOOK_ENCRYPTION_KEY`
- les variables Supabase serveur déjà requises par PACTORA.

Sans `CRON_SECRET` ou clé de chiffrement, le worker refuse de traiter la file. Les migrations de webhook doivent être appliquées avant d'activer la fonctionnalité.
