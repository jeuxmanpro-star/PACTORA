# Partage sécurisé des reçus

## Fonctionnement

- Chaque lien est un jeton aléatoire de 256 bits encodé en base64url.
- Le serveur ne persiste que le condensat SHA-256 du jeton. Le jeton brut n'est renvoyé qu'à la création et n'est pas récupérable ensuite.
- La durée est choisie entre 1 et 30 jours (7 jours par défaut).
- Un propriétaire, administrateur ou gestionnaire autorisé peut révoquer un lien immédiatement.
- Le lien public expose une fiche de reçu limitée ; les coordonnées du payeur ne sont pas exposées dans la réponse de métadonnées.
- Le PDF est produit à la demande par une fonction distincte qui valide à nouveau le jeton.
- Les consultations, téléchargements, créations et révocations alimentent un journal append-only.
- Un plafond de 1 000 accès par lien borne l'utilisation d'un jeton compromis.

## Configuration de déploiement

Définir `NEXT_PUBLIC_APP_URL` avec l'origine canonique HTTPS de l'application, par exemple `https://app.example.com`. La création de liens est volontairement désactivée si cette origine n'est pas configurée ou n'utilise pas HTTPS (localhost est accepté en développement).

Les variables Supabase publiques habituelles doivent être présentes : `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Aucun secret service-role n'est exposé aux routes publiques.

## Limites de livraison

Cette version crée et révoque les liens et permet de les copier. Elle ne prétend pas envoyer un e-mail ou un SMS : aucun fournisseur de livraison externe n'est configuré dans ce chantier. L'intégration e-mail/SMS devra être branchée sur un fournisseur réel, avec file d'attente, tentatives, idempotence et états de livraison vérifiables.

## Tests

La CI vérifie la structure de migration et exécute le scénario PostgreSQL qui couvre création, consultation anonyme, résolution PDF, jeton inconnu, révocation et journal d'événements.
