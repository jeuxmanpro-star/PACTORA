# Expiration automatique des pièces institutionnelles

PACTORA traite chaque jour les pièces institutionnelles acceptées dont la date d'expiration est arrivée.

## Cycle de vie

- Le cron quotidien appelle une route serveur protégée par `CRON_SECRET`.
- La route utilise exclusivement `SUPABASE_SERVICE_ROLE_KEY` côté serveur.
- Le processeur PostgreSQL sélectionne les pièces acceptées échues avec `FOR UPDATE SKIP LOCKED`, par lots plafonnés à 200.
- Une pièce passe à `expired` une seule fois ; une nouvelle exécution ne duplique pas les événements.
- Chaque transition ajoute un événement append-only et une entrée au journal d'audit.
- Le trigger Trust Engine existant recalcule un nouvel instantané immuable après le changement de statut.
- Une invocation traite au maximum cinq lots (1 000 pièces) ; si le backlog dépasse ce plafond, le prochain cron le reprend.

## Sécurité et reprise

- Exécution SQL réservée à `service_role`, sans droit d'appel pour `anon` ou `authenticated`.
- Comparaison à temps constant du secret cron.
- Date future refusée et taille de lot bornée entre 1 et 500.
- Verrouillage concurrent `SKIP LOCKED` : plusieurs exécutions ne traitent pas simultanément la même pièce.
- Les versions de fichiers et les instantanés de preuve restent immuables ; seule la transition d'état du dossier change.

## Limites

Cette automatisation ne certifie pas la validité juridique d'une pièce et ne contacte aucun registre public. Elle applique uniquement la date d'expiration déclarée et acceptée par un reviewer habilité. Aucune notification e-mail/SMS n'est prétendue.
