# Demandes de cotation fournisseurs (RFQ)

## Objectif
Comparer plusieurs offres sur une demande commune avant de créer un bon de commande. Une RFQ est organisationnelle et référence de deux à cinquante fournisseurs actifs.

## Cycle d'achat
1. Un responsable crée une consultation avec échéance, devise, description et 1 à 100 lignes demandées.
2. Il émet la consultation et crée un lien d'accès externe individuel pour chaque fournisseur invité.
3. Le fournisseur ouvre son portail sans créer de compte PACTORA, consulte uniquement sa consultation et transmet une offre détaillée.
4. L'offre doit chiffrer exactement une fois chaque ligne demandée. Le serveur calcule les sous-totaux et taxes en unités monétaires mineures.
5. Le comparateur classe les offres par total TTC, affiche la référence, le délai et la date de validité.
6. Un responsable sélectionne une offre non expirée. La sélection est atomique : la consultation passe à awarded, l'offre choisie est marquée selected, les autres declined et un bon de commande brouillon est créé à partir des prix sélectionnés.
7. Le bon créé suit son circuit normal : soumission, approbation indépendante puis émission.

## Portail externe
- Un lien est créé pour un couple consultation/fournisseur et expire entre 1 et 30 jours (14 jours par défaut).
- Le jeton comporte 256 bits aléatoires ; seul son SHA-256 est stocké.
- Le jeton est transmis dans le fragment URL (#...), supprimé de la barre d'adresse avant tout appel réseau, puis envoyé dans le corps POST. Il n'est jamais placé dans un chemin ou une query string.
- Le fournisseur ne voit que le nom de l'organisation, son propre nom, les lignes demandées, la devise et l'échéance. Les autres fournisseurs, leurs offres et les informations internes restent privées.
- Une soumission réussie révoque le lien. Un responsable peut émettre un nouveau lien, ce qui révoque le précédent.
- Le lien est un accès porteur : toute personne qui le possède peut répondre. Le responsable doit le transmettre au bon contact par un canal sûr.
- L'interface génère un lien à copier ; l'envoi automatique par e-mail/SMS n'est pas encore configuré.

## Contrôles de sécurité
- RLS activé sur le registre des liens ; aucun accès direct aux lignes pour anon/authenticated.
- Émission de liens réservée aux responsables actifs de l'organisation, à une RFQ ouverte et à un fournisseur invité actif avec adresse e-mail renseignée.
- Résolution et soumission publiques accessibles uniquement par jeton SHA-256 valide, non expiré et non révoqué.
- Une seule offre par fournisseur et consultation ; verrouillage transactionnel du lien et de la RFQ contre les doubles soumissions.
- Chaque ligne doit être chiffrée exactement une fois ; prix, taxe, délais, dates et tailles sont validés côté serveur.
- Les données retournées par le portail sont strictement limitées ; aucune pièce jointe n'est encore acceptée.

## Limites explicites
- Pas d'envoi automatique d'invitations par e-mail/SMS.
- Pas de pièces jointes de devis, négociation en plusieurs tours ni scoring pondéré.
- Le comparateur trie par montant TTC ; délai et validité restent visibles mais ne constituent pas un score automatique.
- Le bon créé reste un brouillon soumis au contrôle d'approbation existant.
