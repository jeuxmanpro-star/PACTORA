# PACTORA — impression, tickets thermiques et reçus

## Objectif

L'impression est une sortie métier de PACTORA, pas un simple bouton décoratif. Un même document commercial doit pouvoir être consulté à l'écran, imprimé sur papier bureautique et présenté sur un rouleau thermique sans changer ses données financières.

## Formats actuellement ajoutés

Le détail d'un document commercial propose trois formats :

- **A4 / PDF** : mise en page bureautique existante, adaptée à l'archivage et à l'impression classique.
- **Ticket thermique 80 mm** : présentation monochrome compacte pour les imprimantes de caisse 80 mm.
- **Ticket thermique 58 mm** : présentation plus étroite, avec retours à la ligne et densité adaptés aux petits rouleaux.

Les variantes thermiques réutilisent les lignes, quantités, prix unitaires, taxes, sous-total, total et notes déjà enregistrés. Elles ne recalculent pas les montants côté navigateur et ne créent aucun paiement. La simulation animée de l’imprimante est strictement réservée à l’écran et est exclue de toute sortie papier/PDF.

## Distinction métier essentielle

Une facture imprimée sur papier thermique reste une facture commerciale. Elle ne devient pas automatiquement un ticket de caisse fiscal, une preuve de paiement ou un reçu d'encaissement.

Un **reçu de paiement** doit être conçu comme une sortie distincte, liée à un enregistrement de paiement existant et immuable. Il devra présenter uniquement les informations réellement disponibles : organisation, référence de facture, date, montant reçu, devise, moyen de paiement et référence éventuelle. Il ne doit jamais être généré à partir d'un simple brouillon de facture ni prétendre qu'un paiement a eu lieu sans écriture correspondante.

Les obligations légales et fiscales dépendent du pays, du statut de l'organisation et du type d'activité. Les formats actuels sont des mises en page techniques ; ils ne constituent pas une certification de conformité fiscale.

## Règles de présentation

- Noir sur blanc, sans dégradé, transparence, WebGL ou arrière-plan coloré.
- Typographie compacte mais lisible, chiffres tabulaires et montants alignés.
- Pas de colonnes trop étroites ni de contenu coupé sur 58 mm.
- Les noms et descriptions longs doivent revenir à la ligne.
- Les blocs de lignes et les totaux doivent éviter les coupures autant que possible.
- L'interface doit laisser l'utilisateur choisir le format avant d'ouvrir la boîte d'impression.
- Le pilote de l'imprimante reste responsable du papier chargé, de la largeur réellement configurée, des marges matérielles et de la découpe.

## Validation restant à effectuer

- Vérifier le rendu A4 et PDF dans Chromium.
- Vérifier les largeurs 80 mm et 58 mm sur les pilotes d'imprimantes correspondants.
- Contrôler les libellés longs, les notes, les grands nombres de lignes, les devises XOF sans décimales et les devises à unités mineures.
- Tester le mode sombre à l'écran puis s'assurer que l'impression reste monochrome.
- Ajouter des tests de rendu et de non-régression.
- Vérifier avec Chromium que la simulation animée reste masquée dans les trois formats d’impression.
- Concevoir séparément le reçu de paiement et ses règles d'autorisation.
- Vérifier les exigences fiscales locales avant de présenter une sortie comme document fiscal conforme.

## Évolution future

Le composant React Bits Pro Receipt Printer reste une référence d'interaction/animation à évaluer, pas une dépendance requise pour imprimer. Le rendu métier doit rester disponible sans cette bibliothèque, sans clé de licence et sans connexion réseau.


## Justificatif individuel d'encaissement

Chaque paiement enregistré sur une facture dispose maintenant d'une action d'impression dédiée. Le justificatif reprend uniquement les données persistées du paiement : identifiant, date, montant, mode et référence lorsqu'elle existe, ainsi que le numéro de facture associé.

Ce document est un justificatif d'enregistrement du paiement dans PACTORA. Il complète la facture et ne la remplace pas ; aucun numéro de reçu réglementaire, statut fiscal ou signature n'est inventé. L'impression isole le justificatif sélectionné et ne réimprime pas la facture complète ni la simulation animée.
