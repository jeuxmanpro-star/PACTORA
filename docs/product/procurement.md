# Achats et approvisionnement

## Périmètre

Le module Procurement gère le cycle d'engagement fournisseur avant la dépense : création d'un bon de commande, soumission, approbation indépendante, émission, réception partielle ou complète, puis rapprochement des factures fournisseur avec le registre des dépenses.

## Cycle de vie

1. Un membre actif crée un brouillon avec un fournisseur actif, une devise, des dates et 1 à 100 lignes.
2. Le créateur soumet le bon. Les conditions commerciales deviennent immuables.
3. Un responsable distinct approuve ou rejette explicitement la demande ; le rejet exige un motif de 5 à 1 000 caractères et l'approbation/rejet par le créateur est interdit.
4. Un responsable émet le bon approuvé.
5. Un responsable enregistre une ou plusieurs réceptions. Les quantités reçues sont cumulatives et ne peuvent pas dépasser les quantités commandées.
6. Le statut passe à `partially_received` ou `received` selon les quantités cumulées.
7. Une commande rejetée devient terminale ; son motif, son auteur et sa date sont conservés pour audit. Le créateur peut repartir d'un nouveau brouillon corrigé.
8. Une dépense fournisseur en brouillon peut être rapprochée du bon émis si le fournisseur et la devise correspondent, si elle n'est pas déjà liée et si le cumul des factures rapprochées ne dépasse pas le total du bon.

## Contrôles financiers

- Montants stockés en unités monétaires mineures entières ; quantités à trois décimales.
- Sous-totaux et taxes calculés par PostgreSQL, jamais acceptés du navigateur.
- Numérotation séquentielle par organisation et année, protégée contre les collisions par la base.
- Les RPC verrouillent les lignes de commande avant les transitions et les réceptions.
- Les réceptions et leurs lignes sont append-only.
- Les lignes et commandes sont cloisonnées par organisation avec RLS.
- Les mutations passent par des RPC SECURITY DEFINER à `search_path` épinglé ; les droits directs d'écriture sur les tables sont révoqués.
- Les événements sont inscrits dans le journal d'audit organisationnel.

## Limites de cette tranche

- Pas encore de portail fournisseur, de demandes de devis multi-fournisseurs, de comparateur d'offres ou de génération PDF du bon.
- Pas de paiement automatique à la réception.
- Le rapprochement lie une dépense brouillon à un bon ; il ne marque pas automatiquement la dépense comme approuvée ou payée.
- Le registre affiche les 100 commandes les plus récentes et les 200 dépenses brouillon disponibles au rapprochement ; pagination et recherche avancée restent à traiter.


Les lignes de bons issus d'une RFQ conservent leur référence d'article du catalogue et leur unité de mesure. Le lien reste organisationnel et protégé par les clés étrangères composites.

## Cycle fournisseur — portail, qualité et litiges

## Portail fournisseur sécurisé\n\n- Un responsable peut générer un lien individuel pour un bon émis, partiellement réceptionné ou réceptionné. La validité est comprise entre 1 et 30 jours ; le plafond est de 100 consultations.\n- La création d'un nouveau lien révoque atomiquement les liens précédents. La révocation manuelle est disponible à tout moment.\n- Le secret est généré côté PostgreSQL ; seul son SHA-256 est conservé. Le secret brut n'est retourné qu'à la création pour transmission manuelle au fournisseur.\n- Le portail public ne nécessite pas de compte fournisseur et n'expose que la commande liée au jeton : identité du fournisseur et de l'acheteur, lignes, quantités, prix, taxes, total et notes. Il ne révèle ni coordonnées privées ni données d'autres commandes.\n- Le fournisseur peut accepter, décliner ou demander une modification avec message et date de livraison proposée. Une seule réponse est autorisée par lien ; l'historique est append-only et visible aux responsables de l'organisation.\n- Les réponses ne changent pas automatiquement le statut interne de la commande : elles constituent une décision fournisseur à examiner par l'organisation.\n- Les pages publiques sont dynamiques et non indexables. Le portail n'envoie pas encore automatiquement les liens par e-mail.\n\n
### Exploitation du portail
1. Le responsable ouvre une commande émise ou réceptionnée et déplie « Portail fournisseur sécurisé ».
2. Il choisit une durée (7, 14 ou 30 jours), génère le lien et le transmet au contact fournisseur par un canal externe de son choix.
3. Le lien affiché n'est révélé qu'à sa création. Toute régénération révoque les liens précédents ; la révocation manuelle coupe immédiatement l'accès.
4. Le fournisseur consulte la fiche sans créer de compte, puis soumet une seule réponse avec son lien : acceptation, refus ou demande de modification et date proposée.
5. La réponse apparaît dans le registre interne, dans l'historique de la commande et dans le journal d'audit. Elle ne modifie pas automatiquement le statut de la commande : un responsable conserve la décision métier.
6. Les responsables peuvent consulter les 100 dernières réponses de leur organisation. Le journal des réponses ne peut être modifié ni supprimé.

Le lien est un secret d'accès : il ne doit pas être publié dans un espace public ni envoyé à un destinataire non vérifié. Le module ne transmet pas encore automatiquement les e-mails et ne fournit pas encore de compte fournisseur permanent.

## Réponse fournisseur et traitement interne

- Un fournisseur répond depuis un lien à durée limitée, révocable et à usage unique.
- Sa réponse originale reste immuable ; elle n'entraîne jamais seule une modification du bon de commande.
- Un responsable de l'organisation peut enregistrer une décision interne distincte : prise en compte, suivi nécessaire ou clôture du dossier.
- Chaque décision interne est append-only, horodatée, attribuée à son auteur et auditée sans recopier le commentaire dans les métadonnées d'audit.
- Plusieurs décisions successives sont conservées ; le registre expose le dernier traitement tout en préservant l'historique complet.
- Les commentaires de suivi sont obligatoires lorsque le statut « suivi nécessaire » est choisi.


## Contrôle qualité des réceptions

- Chaque ligne de réception peut être contrôlée en plusieurs opérations : les quantités acceptées et rejetées sont cumulées séparément.
- La somme des quantités contrôlées ne peut jamais dépasser la quantité réellement livrée sur cette ligne.
- Le rejet exige un motif explicite (5 à 1 000 caractères) ; une acceptation peut être enregistrée sans commentaire.
- Les contrôles sont attribués à un responsable, horodatés, audités et conservés dans un journal append-only.
- Une réception non encore entièrement contrôlée reste ouverte au contrôle ; le contrôle qualité ne réécrit jamais la réception initiale ni les quantités commandées.


## Rapprochement à trois pièces (commande, réception, facture)

Le rapprochement d'une facture fournisseur n'est plus un simple rattachement au montant global du bon de commande. Chaque ligne de facture doit être associée à une ligne du bon approuvé et à des quantités réceptionnées puis explicitement acceptées au contrôle qualité.

- Les quantités facturées cumulées ne peuvent pas dépasser les quantités acceptées et non encore facturées.
- Prix unitaire et taux de taxe doivent correspondre aux conditions approuvées ; tout écart est bloqué pour résolution humaine.
- Toutes les lignes de la facture doivent être rapprochées une fois, dans une même transaction.
- Le rapprochement est réservé aux responsables, cloisonné par organisation et conservé dans un journal append-only.
- L'ancien rattachement au seul montant global est désactivé pour empêcher le contournement du contrôle ligne par ligne.
- Les factures restent en brouillon après rapprochement : leur approbation et leur paiement suivent le circuit financier existant.


## Centre de réclamations et litiges fournisseurs

Les réceptions non conformes, livraisons incomplètes, dommages, écarts de prix et dossiers documentaires peuvent désormais faire l'objet d'une réclamation fournisseur formelle, rattachée à la commande et, si disponible, à une ligne de réception et à une inspection précise.

- Chaque dossier possède un identifiant, une catégorie, une priorité, une demande de résolution, une description factuelle et une échéance de réponse facultative.
- Une réclamation qualité doit référencer une inspection effectivement enregistrée comme rejetée ; les références de lignes et de réceptions sont vérifiées dans le périmètre de la commande.
- Les liens de réponse fournisseur sont des capacités bearer à usage unique, stockées sous forme de hash, révocables, limités dans le temps et en nombre d'accès.
- Le portail externe ne révèle que le dossier nécessaire à la réponse. La réponse du fournisseur est immuable et horodatée.
- Les décisions internes (examen, demande de complément, résolution, clôture) sont séparées des déclarations du fournisseur et conservées dans un journal append-only.
- Une résolution « avoir fournisseur reçu » exige une référence et un montant justificatifs. Cette phase conserve ces éléments dans le dossier de réclamation ; elle ne crée pas encore d'écriture comptable, d'allocation ni de décaissement. Le sous-ledger financier sera raccordé dans une phase distincte.
- Les transitions sensibles sont réservées aux responsables et chaque changement important est audité sans recopier les commentaires privés dans les métadonnées d'audit.
- Les preuves et réponses restent cloisonnées par organisation ; les tables de jetons ne sont jamais lisibles directement par les utilisateurs authentifiés.

Le prochain raccord financier distinct devra convertir une pièce justificative validée en écriture contrôlée dans le sous-ledger fournisseurs, sans permettre à une simple réponse de portail de modifier une dette ou un paiement.

**Frontière comptable :** les décisions de réclamation sont tracées, mais ne modifient pas encore les soldes fournisseurs, les paiements ni les journaux comptables. Le grand livre des avoirs sera intégré avec ses contrôles SYSCOHADA dans une phase financière séparée.

## Grand livre des avoirs fournisseurs

Les avoirs reçus ne sont plus de simples références documentaires : une résolution de réclamation « avoir fournisseur reçu » crée atomiquement une pièce dans le sous-ledger des crédits fournisseurs.

- Le registre conserve le fournisseur, la référence, la date d'émission, la devise, le montant, l'auteur et, lorsqu'il existe, le dossier de réclamation source.
- Une référence ne peut pas être enregistrée deux fois pour le même fournisseur et la même organisation ; un dossier de réclamation ne peut produire qu'un seul avoir.
- Les notes de crédit et leurs affectations sont append-only. Aucun montant historique n'est écrasé.
- Un responsable peut affecter un avoir à une dépense approuvée du même fournisseur et de la même devise, dans la limite du solde disponible de l'avoir et du solde dû de la facture.
- Les affectations partielles sont possibles ; un même avoir peut solder plusieurs dépenses et une dépense peut être réglée par plusieurs avoirs.
- Le statut financier de la dépense est recalculé sur la somme des décaissements réels et des avoirs affectés. Le solde restant est calculé comme total approuvé moins paiements cash moins crédits imputés.
- Les paiements ultérieurs sont plafonnés au solde net restant, y compris au niveau du déclencheur SQL. Les allocations concurrentes verrouillent la note et la dépense pour empêcher les doubles imputations.
- Les avoirs ne créent aucun mouvement de trésorerie. Les sorties cash restent dans le journal des paiements et les vues de trésorerie ne comptabilisent que les mouvements réels.
- L'affectation est auditée séparément du décaissement ; la référence et la pièce source restent consultables sur la fiche dépense.

Le cycle prend désormais en charge : réclamation → preuve d'avoir reçu → sous-ledger fournisseur → affectation à une facture → solde fournisseur net. Les remboursements effectivement reçus en espèces et les rapprochements bancaires des crédits restent des flux distincts à construire.

- Les budgets affichent séparément l'engagement brut, les avoirs imputés, l'engagement net et les paiements cash ; la disponibilité budgétaire tient compte des crédits sans les assimiler à des décaissements.

## Remboursements fournisseurs reçus

Les remboursements en espèces reçus d'un fournisseur sont traités comme des entrées de trésorerie distinctes des avoirs non monétaires.

- Un remboursement ne peut être enregistré que sur une réclamation résolue avec le code `refund_received` et un montant autorisé strictement positif.
- Les remboursements partiels sont permis ; le cumul de tous les reçus ne peut jamais dépasser le montant autorisé sur la réclamation.
- Chaque reçu référence un compte de trésorerie actif de la même organisation et de la même devise, une date de valeur, un mode et une référence de paiement.
- Les reçus sont append-only, isolés par organisation et réservés à l'enregistrement par un responsable.
- Les entrées apparaissent dans le journal de trésorerie et dans les soldes de comptes ; elles augmentent la liquidité disponible pour les sorties ultérieures.
- Un remboursement reçu ne réduit pas directement le solde d'une facture fournisseur : il constitue un encaissement réel. Un avoir fournisseur, lui, reste une compensation non monétaire distincte.
- Une même référence de reçu ne peut pas être réutilisée pour le même fournisseur.

Le registre des avoirs et celui des remboursements ne doivent jamais être additionnés comme s'il s'agissait de cash : seuls les reçus de remboursement alimentent les comptes de trésorerie.
