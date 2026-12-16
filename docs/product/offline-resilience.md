# PACTORA — Résilience réseau et mode hors ligne

## Objectif

Rendre l'application installable et préserver un point de reprise lisible lorsque le réseau est indisponible, sans transformer le navigateur en copie locale des dossiers métier.

## Capacités livrées

- Manifeste Web App en français, affichage standalone, icônes et couleurs de marque.
- Enregistrement du service worker uniquement dans un contexte sécurisé (HTTPS ou localhost).
- Pré-cache de l'écran hors ligne et des icônes.
- Cache limité aux ressources statiques Next.js versionnées et aux ressources publiques explicitement listées.
- Mise en cache de la page d'accueil publique uniquement après une réponse réseau réussie.
- Repli générique hors ligne pour les navigations non disponibles.
- Rotation des caches PACTORA obsolètes et plafond de 120 entrées dans le cache statique.

## Frontière de sécurité

Le service worker ne met jamais en cache :
- les requêtes non-GET ;
- les réponses des pages privées de l'espace organisation ;
- les API, routes de téléchargement, fichiers privés et documents signés ;
- les réponses d'authentification, invitations ou webhooks ;
- les ressources provenant d'une autre origine.

Une navigation privée échouée hors ligne affiche une page générique qui ne révèle ni l'URL demandée ni l'existence d'un document. Aucune mutation n'est mise en file d'attente : paiements, signatures, envois, changements de statut et autres écritures doivent être réalisés en ligne et confirmés par le serveur.

## Limites explicites

Ce bloc ne fournit pas de synchronisation offline, d'édition locale, de file de mutations, de stockage IndexedDB métier ni de notification push. Il ne promet pas un accès hors ligne aux factures ou aux dossiers. L'installation dépend des capacités du navigateur et nécessite HTTPS en production.

## Vérifications

La suite Vitest vérifie le manifeste, l'enregistrement sécurisé, les méthodes/origines autorisées, la politique de cache public, la limite de taille et la rotation des caches. Le build Next.js doit également confirmer la génération de /manifest.webmanifest et /offline.
