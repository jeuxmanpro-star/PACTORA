# Signatures d’API et webhooks

Le module `src/lib/api-signature.ts` fournit une primitive serveur HMAC-SHA256 versionnée pour signer et vérifier les webhooks sortants/entrants.

- Format d'en-tête : `t=<unix-seconds>,v1=<hex-sha256>`.
- Message signé : horodatage, séparateur point, puis corps HTTP brut exact.
- Comparaison de signature en temps constant via `timingSafeEqual`.
- Fenêtre temporelle par défaut de 300 secondes contre les rejeux différés.
- Clé secrète minimale de 32 octets.
- Les corps JSON doivent être vérifiés avant parsing, avec les octets reçus réellement.

Cette primitive n'est pas à elle seule un gestionnaire de webhooks : chaque endpoint doit encore authentifier le tenant, appliquer l'idempotence, journaliser les événements et gérer les retries. Ne jamais exposer le secret côté navigateur.
