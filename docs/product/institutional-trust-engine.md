# Institutional Trust Engine

Le moteur calcule une évaluation opérationnelle déterministe du profil déclaré, des pièces institutionnelles, de leurs décisions/expirations et du dernier événement fournisseur authentifié.

## Règles de confiance
- Huit champs de préparation du profil sont évalués : dénomination, type, pays, immatriculation, adresse, e-mail, téléphone et site HTTPS (site facultatif). L'identifiant fiscal reste facultatif dans cette base générique.
- Les pièces sont évaluées sur leur version courante, leur statut de revue et leur date d'expiration.
- La dernière décision fournisseur est prise en compte.
- Le statut « verified » exige simultanément un profil marqué verified par le flux autorisé, un événement fournisseur verified, un profil complet et toutes les pièces déposées acceptées et non expirées.
- L'acceptation d'une pièce ne suffit jamais à vérifier une organisation.

## États
draft, incomplete, in_review, needs_information, evidence_accepted, provider_pending, verified, rejected et expired.

Chaque actualisation produit un snapshot immuable, son SHA-256 et un événement append-only. Seuls les propriétaires/administrateurs de l'organisation peuvent exécuter et lire les évaluations.

## Limites
La base de champs est générique et ne prétend pas définir les obligations légales d'un pays ou d'un type d'entité. Aucun registre public, service KYC/KYB réel, OCR ou contrôle biométrique n'est interrogé. L'actualisation est explicite ; l'automatisation après chaque mutation reste à construire.
