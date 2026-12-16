# Demandes de cotation fournisseurs (RFQ)

## Objectif
Comparer plusieurs offres sur une demande commune avant de créer un bon de commande. Une RFQ est organisationnelle et référence de deux à cinquante fournisseurs actifs.

## Cycle
1. Un responsable crée une consultation avec échéance, devise, description et 1 à 100 lignes demandées.
2. Il émet la consultation ; les fournisseurs invités sont identifiés dans le registre interne.
3. Les offres reçues sont saisies par un responsable dans Pactora. Chaque offre doit chiffrer exactement une fois chaque ligne demandée.
4. Le comparateur classe les offres par total TTC, affiche la référence, le délai et la date de validité.
5. Un responsable sélectionne une offre non expirée. La sélection est atomique : la consultation passe à awarded, l'offre choisie est marquée selected, les autres declined et un bon de commande brouillon est créé à partir des prix sélectionnés.
6. Le bon de commande conserve son circuit normal : soumission, approbation indépendante puis émission.

## Contrôles
- Fournisseurs invités actifs et rattachés à la même organisation.
- Au moins deux fournisseurs et au plus cinquante.
- Devise unique de la consultation ; calcul des montants par PostgreSQL en unités monétaires mineures.
- Offres complètes, une seule offre par fournisseur et consultation.
- Verrouillage de la RFQ pendant la saisie d'offre et l'attribution.
- Offre expirée non attribuable.
- Attribution et création du bon dans une même transaction.
- RLS de lecture par organisation ; écritures directes révoquées, mutations via RPC SECURITY DEFINER à search_path épinglé.
- Audit des créations, émissions, offres reçues et attributions.

## Limites explicites
- Cette version ne transmet pas encore de courriels aux fournisseurs et ne propose pas de portail externe. La saisie des offres est effectuée par un membre habilité après réception hors plateforme.
- Pas de pièces jointes de devis, négociation en plusieurs tours ni scoring pondéré.
- Le comparateur trie par montant TTC ; délai et validité restent visibles mais ne constituent pas un score automatique.
- Le bon créé reste un brouillon soumis au contrôle d'approbation existant.


## Portail fournisseur externe

Une fois la RFQ émise, un responsable peut générer un lien privé distinct pour chaque fournisseur invité. Les liens ont une durée de validité choisie entre 1 et 30 jours, un quota d'accès, et peuvent être révoqués ou remplacés. La génération retourne les URL en clair une seule fois ; seule leur empreinte SHA-256 est conservée en base.

Le portail public `/rfq/[token]` ne demande pas de compte Pactora. Il présente uniquement l'organisation émettrice, le fournisseur destinataire, l'objet, l'échéance, la devise et les lignes demandées. Le fournisseur renseigne sa référence de devis, son délai, sa validité, ses notes et un prix unitaire / taux de taxe pour chaque ligne. Le serveur recalcule tous les montants ; une offre incomplète, dupliquée, expirée ou soumise après clôture est rejetée.

Les offres déposées via le portail sont marquées `submission_channel=supplier_portal`, sans inventer un utilisateur interne comme auteur. Leur contenu et leurs lignes restent immuables après dépôt. Une offre déjà reçue ne peut pas être remplacée par le même lien. La révocation coupe immédiatement les accès ; le portail n'indexe pas les pages et utilise une politique de référent restrictive.

La transmission des liens reste manuelle (copie individuelle depuis le centre Achats). Aucun email automatique n'est envoyé dans cette tranche. Les pièces jointes, la négociation multi-tours et la modification d'une offre après dépôt sont hors périmètre.
