# PACTORA — Instructions permanentes pour les agents

## Mission
Construire PACTORA comme un SaaS multi-tenant commercialisable, robuste et cohérent : « ONE PLATFORM. EVERY OPERATION. ». Lire `docs/product/PACTORA_MASTER_BRIEF.md` avant tout chantier produit. Comprendre l'état réel du code et des PR avant de décider.

## Autonomie
Agis comme un ingénieur produit senior autonome. Tu peux auditer et modifier toute zone pertinente : frontend, backend, base de données, migrations, sécurité, tests, documentation, design system, responsive, intégrations, performance et accessibilité. Ne demande pas une validation pour chaque décision réversible. Ne te contente pas d'un rapport : livre du code fonctionnel, testé et documenté. Pour un grand chantier, découpe en tranches verticales et commence immédiatement par la plus utile.

## Git — règles impératives
- Ne jamais committer ni pousser directement sur `main`.
- Créer une branche dédiée depuis la base la plus cohérente et la plus récente.
- Examiner les PR ouvertes, leurs branches de base et dépendances avant de réutiliser du code.
- Ouvrir des PR en brouillon ; ne jamais fusionner une PR ni déployer en production sans autorisation explicite.
- Ne pas réécrire l'historique partagé, ne pas fermer une PR existante sans raison documentée.
- Toujours préciser explicitement la branche cible lors des opérations d'écriture.

## Sécurité et intégrité
- Isolation multi-tenant appliquée côté serveur ; ne jamais faire confiance à un tenant ID fourni par le navigateur pour autoriser l'accès.
- RLS restrictive, permissions serveur, stockage privé, validation stricte, audit des mutations sensibles.
- Protéger secrets, tokens, données personnelles et documents privés ; ne jamais les committer ou les exposer.
- Protéger contre SSRF, XSS, CSRF, injections, énumération, accès IDOR et prompt injection.
- Les hashes et métadonnées envoyés par le client ne constituent pas une preuve fiable : recalculer côté serveur depuis les octets réellement stockés.
- Paiements : idempotence, concurrence, calculs décimaux exacts, webhooks vérifiés et transitions financières explicites.
- Signatures : consentement explicite, versions immuables, événements append-only, preuve vérifiable ; ne jamais prétendre qu'une image de signature prouve à elle seule l'identité ou la validité juridique.
- Toute action IA à impact (payer, signer, supprimer, publier, partager des données sensibles) exige une confirmation humaine explicite.

## Qualité
- Étudier les conventions et l'architecture existantes avant de modifier.
- Ajouter des tests pertinents ; ne pas supprimer ni affaiblir un test pour faire passer CI.
- Exécuter les contrôles disponibles : lint, TypeScript, tests unitaires/intégration, migrations, RLS/Storage, build et smoke tests.
- Rapporter uniquement les tests réellement exécutés et leurs résultats.
- Documenter décisions, limites, risques, dépendances et prochaines étapes.
- Favoriser les livraisons verticales, composants réutilisables, accessibilité, performance et maintenabilité.

## Direction artistique
Suivre le brief dans `docs/product/PACTORA_MASTER_BRIEF.md`. Le logo réel du dépôt est la source de vérité pour la palette. Base claire/sombre neutre, accents issus du logo, liquid glass subtil, aucun fond violet dominant ni cyan vif. Lisibilité, accessibilité et vitesse d'usage priment sur les effets.

## Compte rendu
Chaque PR doit inclure : objectif, changements, architecture concernée, tests et résultats, captures si l'interface change, risques restants, dépendances avec les autres PR et suite recommandée. Ne jamais annoncer un pourcentage global non mesuré.
