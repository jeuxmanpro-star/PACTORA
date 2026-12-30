# PACTORA — audit produit et dépôt (26 décembre 2026)

## Périmètre et méthode

Audit de l'arborescence GitHub complète de `main`, des scripts, des migrations, des tests, de la documentation, des workflows CI et d'un échantillon ciblé de PR ouvertes. Cet audit statique ne remplace pas une recette manuelle de chaque parcours dans un environnement Supabase isolé.

Snapshot de code avant l'ajout de ce rapport : `124239871c2f27d98f58fb9317c0a554a2b3ae32`.

## Inventaire vérifié

- 748 fichiers suivis dans le dépôt.
- 335 fichiers sous `src/app/`.
- 120 fichiers sous `src/lib/`.
- 188 migrations sous `supabase/migrations/`.
- 63 fichiers de tests unitaires, d'intégration ou navigateur avec suffixe `.test.*` / `.spec.*`.
- Le dépôt est un monolithe modulaire Next.js 15 / React 19 / TypeScript avec Supabase/PostgreSQL, RLS, Storage privé et RPC SQL.
- Les domaines repérés incluent identité/workspaces, CRM, commerce, comptabilité, trésorerie, achats, contrats, documents, signatures, tâches, notifications, automatisations, analytics, finances personnelles et ateliers créatifs.

Le nombre de fichiers, de migrations ou de tests décrit la taille du dépôt, pas son taux de finition.

## Estimation d'avancement produit

**Estimation actuelle : 63 % (moyenne de 18 domaines, pondération égale).**

Chaque domaine reçoit une note indicative de 0 à 100 selon la présence sur `main`, la connexion du parcours UI → serveur → persistance, les tests présents et les limites connues. Cette grille est une estimation d'ingénierie et non une mesure automatique. Après l'intégration du Studio de reçus & bons et l'amélioration de son retour de sauvegarde et de son aperçu fixe, la moyenne indicative est passée à 62,5 %, arrondie à 63 %.

| Domaine produit | Estimation |
| --- | ---: |
| Identité, authentification et organisations | 75 % |
| CRM et contacts | 75 % |
| Devis, factures et cycle commercial | 80 % |
| Paiements, remboursements et reçus | 70 % |
| Comptabilité SYSCOHADA | 60 % |
| Trésorerie et rapprochements | 70 % |
| Achats et approvisionnement | 60 % |
| Coffre documentaire et fichiers privés | 75 % |
| Signatures et preuves | 70 % |
| Tâches, notifications et activité | 65 % |
| Automatisations | 60 % |
| Espace personnel et finances | 65 % |
| Ateliers créatifs et documents | 75 % |
| Analytics et exports | 65 % |
| Direction artistique, responsive et accessibilité | 47 % |
| Mode hors ligne et reprise | 50 % |
| Intégrations, API et marketplace | 45 % |
| Exploitation, sauvegardes et lancement | 20 % |

Cette estimation ne signifie pas que 62 % des tests passent ou que le produit est prêt à commercialiser. Les parcours comptables, les autorisations, les interfaces, les intégrations et les opérations de production ont encore des validations manuelles à effectuer.

## Travaux présents sur main lors de l'audit

- Cycle commercial, détail des documents, reçus de paiement et parcours de trésorerie déjà présents dans l'application.
- LOCUS : capture facultative de localisation du signataire avec consentement, associée à la preuve de signature.
- RELAY : délégation contrôlée à usage unique d'une demande de signature.
- OFFLINE : écran de secours Service Worker qui exclut volontairement les routes privées et les réponses API du cache.
- Coffre de brouillons commerciaux basé sur PowerSync SQLite local-only, avec payload AES-GCM, clé de navigateur non exportable, contrôle de révision, sauvegarde automatique après inactivité, restauration, suppression et synchronisation cloud explicite via Supabase RPC.
- Centre de sortie documentaire intégré au détail des factures et aux reçus de paiement : aperçu animé, impression navigateur/PDF, sélection A4/A5/ticket et impression thermique ESC/POS directe depuis le navigateur lorsque le matériel et le navigateur le permettent.
- Studio de reçus et bons enrichi : indicateur visible de sauvegarde locale chiffrée, aperçu conservé dans le champ de vision pendant l'édition, et séparation utilisateur/organisation des brouillons.
- README et guide de démarrage actualisés pour travailler depuis `main` et appliquer toute la suite des migrations locales.

## Limites techniques à ne pas masquer

- Le chiffrement AES-GCM est appliqué au champ payload des brouillons ; les métadonnées SQLite ne sont pas chiffrées par ce code.
- La clé locale est stockée dans IndexedDB. La suppression des données du site ou du trousseau peut rendre les copies locales chiffrées irrécupérables.
- Le coffre PowerSync est local-only. Aucun PowerSync Service ni Sync Streams n'est configuré ; les copies cloud sont synchronisées explicitement via des actions Supabase.
- Le Service Worker ne rend pas le workspace privé navigable hors ligne.
- L'aperçu thermique n'est pas une intégration matérielle ESC/POS.
- Le contrôle des tests sur le dernier commit doit être lu sur le workflow CI de ce SHA exact ; les pushes successifs ont annulé plusieurs exécutions intermédiaires.
- La présence de migrations ne prouve pas qu'elles ont été appliquées à une base de production.
- Aucun déploiement de production ni exercice de restauration de sauvegarde n'est affirmé dans cet audit.

## CI au moment de l'audit

Le workflow CI #5659, déclenché sur le commit `124239871c2f27d98f58fb9317c0a554a2b3ae32`, était en attente. Plusieurs runs précédents avaient été annulés par des pushes ultérieurs ; le run #5642 avait échoué avant les corrections qui ont suivi. Ne pas annoncer une CI verte avant de vérifier le résultat du run correspondant au SHA courant.

## État des branches et PR

La requête GitHub a renvoyé la première page plafonnée à 100 PR ouvertes et la première page plafonnée à 100 branches : il existe donc un important arriéré de branches/PR, dont beaucoup sont empilées et en brouillon. Plusieurs PR #160–#162 portent des travaux déjà recopiés directement dans `main`. Les anciennes branches empilées ne doivent pas être fusionnées automatiquement : comparer leur diff à `main`, vérifier les migrations et les tests, puis fermer ou archiver uniquement après confirmation qu'elles sont obsolètes. Aucune PR n'a été fusionnée pendant cet audit.

## Priorités restantes

1. Exécuter la CI complète sur un SHA stable et corriger les erreurs à leur source.
2. Faire une recette E2E des parcours commerciaux, paiements, comptabilité, achats, documents et signatures avec deux organisations et plusieurs rôles.
3. Finir la reprise hors ligne : tests de concurrence, sauvegarde/restauration de clé, politique de récupération et chiffrement des métadonnées si requis.
4. Compléter les tests d'accessibilité, responsive et multi-navigateurs, puis terminer l'identité visuelle de la connexion et du workspace.
5. Finaliser les intégrations externes et les workflows d'envoi réels (courriels, matériel d'impression si nécessaire).
6. Mettre en place staging isolé, surveillance, alertes, sauvegardes vérifiées et procédure de restauration.
7. Faire les revues juridiques/fiscales locales des documents, signatures et règles comptables avant commercialisation.

## Définition de terminé

Un domaine n'est déclaré terminé qu'après un parcours utilisateur complet depuis l'interface jusqu'à la persistance, les contrôles d'accès et les retours d'erreur, avec tests ciblés verts sur le SHA courant. Le lancement global exige en plus une recette staging, une restauration testée, une revue sécurité et une validation juridique/fiscale.

## Recherche externe et choix d'architecture du Studio (26 décembre 2026)

La capture fournie par l'utilisateur a été comparée à Receipt Baker et à des projets open source existants.

- Receipt Baker documente un éditeur organisé par sections (logo, en-tête, date/heure, informations, articles, totaux, paiement, message, QR/code-barres), avec aperçu en direct, et dans son changelog un aperçu fixe, zoom, undo/redo et navigation en cliquant une section du reçu. Ces comportements servent de référence UX, sans recopier son code propriétaire.
- `pdfme/pdfme` est un projet TypeScript avec générateur PDF et interface de création de modèles, publié sous licence MIT. Il est candidat pour de futurs modèles PDF structurés, mais le Studio existant utilise déjà `pdf-lib` et son moteur de mise en page dédié ; remplacer ce moteur immédiatement créerait un risque sans bénéfice démontré.
- `RaisNafis/struk-designer-editor` décrit un éditeur thermique drag-and-drop avec export multi-cible, mais sa licence n'a pas été confirmée pendant cette vérification. Aucun code de ce dépôt n'a donc été copié dans PACTORA.
- `Receipt Baker` est une référence produit, pas une source de code à copier. Aucune extraction de code propriétaire n'a été effectuée.

Les derniers ajustements PACTORA ajoutent un statut de sauvegarde locale chiffrée et maintiennent l'aperçu visible sur grand écran. La CI du SHA `84cd6db2f3432acb2ce2fa609680d261253a793b` est encore en attente au moment de la mise à jour de ce rapport.


## Mise à jour technique (27 décembre 2026)

### Impression thermique et reçus

Le parcours de sortie a été étendu après l'audit initial :

- Le Studio de reçus et bons prend en charge l'envoi ESC/POS direct en USB et port série, la rasterisation monochrome, l'envoi par blocs, l'initialisation et la coupe en fin de ticket.
- Le débit du port série est configurable (9 600 à 115 200 bauds) dans le Studio.
- Le composant partagé `ReceiptPrinter` sait retrouver les périphériques USB et série déjà autorisés, reconnecter un périphérique et choisir le format 58/80 mm.
- Le reçu de paiement historique réutilise désormais ce centre de sortie ; il expose le montant réellement encaissé, le payeur, le mode, la référence et la facture source dans l'aperçu et dans le ticket direct.
- Les récapitulatifs thermiques personnalisés replient les libellés et références longs pour éviter les débordements horizontaux.

**Limites vérifiées :** l'impression directe dépend d'un navigateur compatible WebUSB/Web Serial, d'une page HTTPS ou localhost, d'une imprimante ESC/POS et de son débit/protocole. Le code est couvert par des tests unitaires du transport et de l'encodage, mais aucun test physique sur un modèle d'imprimante réel n'est affirmé. Les autres navigateurs gardent l'impression système/PDF comme solution universelle.

### Correctifs de tests DOCX

Les fixtures des tests de versionnage/restauration DOCX ont été corrigées :
- La méthode `Blob.arrayBuffer` de la fixture est configurable pour être espionnée dans le test d'autorisation.
- Le fichier DOCX altéré conserve la taille enregistrée, de sorte que le test atteint bien la vérification SHA-256 au lieu d'échouer prématurément sur la taille.

Le résultat CI doit être contrôlé sur le SHA courant après exécution du workflow ; les exécutions antérieures ont été annulées ou ont échoué sur les anciennes fixtures.


### Renforcement de la confidentialité du coffre hors ligne (27 décembre 2026)

- Le titre et le type de document sont maintenant inclus dans l'enveloppe AES-GCM du brouillon, avec le contenu métier.
- Les colonnes SQLite de titre et de type ne conservent qu'une valeur générique ; les identifiants de portée, révisions et horodatages restent visibles pour l'isolation et le contrôle de concurrence.
- Les anciennes lignes en clair et les premières lignes chiffrées v1 sont migrées au premier accès avec une écriture conditionnelle sur la révision et le contenu d'origine, sans écraser une modification concurrente.
- La validation de cette évolution dépend de la CI du SHA créé ; aucune réussite n'est annoncée avant son résultat.


### Studio d'image — détourage IA local (27 décembre 2026)

Le Studio d'image intègre désormais le moteur open source `@bg0/browser` (projet BG0, licence Apache-2.0 ; licences des poids du modèle à respecter séparément). Le traitement s'effectue dans le navigateur via WebGPU ou WebAssembly, sans téléverser les pixels de l'image. L'interface propose le choix automatique ou le modèle Lite, affiche la progression et permet d'annuler le traitement. Le changement d'image et le démontage du composant annulent aussi le calcul en cours ; un résultat obsolète ne peut plus remplacer l'image courante. La correction du nom de fichier généré conserve correctement le nom de base avant `-sans-fond.png`.

Références techniques : https://bg0.dev/docs/library et https://github.com/opencoredev/bg0

Limites restantes explicites : pas d'ouverture/export PSD ni de sauvegarde d'un projet à calques rééditable ; l'enregistrement dans la bibliothèque reste une image finale aplatie. Le détourage réel dépend des capacités matérielles et du téléchargement initial du modèle.

Le menu d'export de l'éditeur expose aussi les formats PNG, JPEG, WebP, SVG, PDF et JSON pris en charge par la bibliothèque React image editor. La sauvegarde dans la bibliothèque PACTORA reste limitée aux formats raster PNG/JPEG/WebP, avec validation de type et de taille côté interface puis contrôle serveur à l'endpoint des ressources documentaires.

## Mise à jour d'avancement — 27 décembre 2026, PACTORA SIGN

Snapshot du dépôt après les travaux de signature : `65baf2a50a547e6776e176cdeabc94d5233833e9`.

Inventaire GitHub au snapshot : 895 fichiers suivis, 395 sous `src/app/`, 148 sous `src/lib/`, 235 migrations et 81 fichiers de tests. Ces volumes ne mesurent pas la couverture fonctionnelle.

### Livré sur main depuis l'audit précédent

- Création des circuits depuis le coffre documentaire : sélection du document actif et de sa version PDF figée, au lieu de saisir des UUID.
- Participants saisis dans une interface dynamique, avec ordre parallèle/séquentiel et génération de liens individuels.
- Contrôle serveur du document actif, de l'organisation, du MIME PDF, de la taille et de l'empreinte SHA-256 avant création.
- Signature manuscrite dessinée dans la page publique, image PNG privée, validation des dimensions et de l'en-tête, empreinte SHA-256 et association au participant via RPC.
- Assemblage possible d'un PDF final conservant les pages sources et ajoutant une annexe des signatures manuscrites, consentements, dates et empreintes.
- Téléchargement privé du PDF final et du certificat de preuve, réservé aux rôles responsables et contrôlé par empreinte SHA-256.
- Documentation du périmètre et des limites de preuve.

### Vérifications non encore acquises

- Le dernier run visible sur le SHA du snapshot, CI #52166860548, est en attente. Un run précédent sur `be6d5796d1947fac36c46859338f4df31067592f` est encore en cours au moment de cette mise à jour. Ne pas annoncer la CI verte.
- La génération du PDF final, l'upload PNG, la RPC de signature manuscrite et les téléchargements doivent être testés ensemble sur une stack Supabase jetable, puis avec plusieurs participants et deux organisations.
- Une recette visuelle et tactile du canvas est nécessaire sur mobile, tablette et ordinateur.

### Limites et chantiers restants de PACTORA SIGN

- Le PDF final ajoute une annexe de signatures manuscrites ; il ne place pas encore les signatures dans des champs précis au milieu des pages source.
- Cette signature dessinée est une preuve visuelle/technique de signature électronique simple. Elle n'est ni une signature cryptographique PAdES, ni une signature avancée ou qualifiée, et ne certifie pas l'identité du signataire.
- Les invitations et délégations sont encore transmises manuellement. Il faut configurer un fournisseur transactionnel, vérifier les domaines SPF/DKIM/DMARC, ajouter des modèles FR, la gestion des rebonds et les tentatives idempotentes, puis tester en staging.
- Il faut produire des tests de non-régression couvrant l'expiration, la révocation, les jetons à usage unique, l'ordre séquentiel, les images falsifiées, les fichiers trop grands, les erreurs d'upload, la concurrence et le nettoyage des objets orphelins.
- Le certificat et le PDF signé doivent être reliés à une preuve de conservation/horodatage externe si le niveau d'assurance recherché l'exige.

### Priorités globales inchangées

1. Stabiliser la CI sur un SHA courant et corriger chaque échec à la source.
2. Recette E2E inter-organisations et matrice des rôles sur les modules prioritaires.
3. Finaliser l'accessibilité, le responsive et les tests multi-navigateurs.
4. Compléter l'exploitation : staging, secrets, surveillance, alertes, sauvegardes et restauration vérifiée.
5. Vérifier les intégrations externes (courriel, paiements, fiscalité SECeF/FEC, matériel) avant toute promesse de disponibilité.
6. Obtenir les revues juridiques, comptables et sécurité adaptées au Burkina Faso avant commercialisation.
7. Réaliser un audit fonctionnel complet actualisé avant de recalculer un pourcentage global d'avancement.

## Mise à jour de suivi — 28 décembre 2026

Snapshot de code après les derniers blocs UI, impression et sécurité : `72ffb06ad371a88961412ed78f7c0b964ebbc5ea`.

### Nouveaux travaux intégrés sur main

- Navigation workspace : 42 pictogrammes SVG distincts, chacun associé à une famille de modules.
- Micro-interactions de navigation et de raccourcis : survol, états actifs, focus clavier, transitions mesurées et respect de `prefers-reduced-motion`.
- Fil d’Ariane accessible dans la barre supérieure : organisation et module courant, avec adaptation aux petits écrans.
- Impression thermique des documents commerciaux : le ticket d’une facture peut désormais présenter le client, ses coordonnées disponibles et son échéance dans l’aperçu et dans la trame ESC/POS.
- Centre de notifications : validation des destinations stockées, en n’acceptant que des chemins relatifs de même origine ; destinations externes ou ambiguës remplacées par l’historique des notifications.
- Tests unitaires ajoutés pour les destinations de notifications : chemins internes, paramètres/hash, URLs absolues, protocol-relative, antislashs et schémas non HTTP.

### Recherche et références techniques

- Les recommandations Motion pour React ont été utilisées pour les interactions clavier/souris et la prise en compte des préférences de mouvement réduit : https://motion.dev/docs/react-gestures et https://motion.dev/docs/react-accessibility
- Les principes OWASP de validation des destinations et de refus des redirections non fiables ont guidé le durcissement des liens de notifications : https://cheatsheetseries.owasp.org/cheatsheets/Unvalidated_Redirects_and_Forwards_Cheat_Sheet.html
- Les composants du projet restent adaptés à PACTORA ; aucun code propriétaire tiers n'a été copié.

### État des validations au snapshot

- Les tests unitaires du transport thermique et de l'encodage ESC/POS existaient déjà ; les nouveaux tests de validation de liens viennent d'être ajoutés mais ne sont pas encore confirmés verts.
- Le workflow GitHub CI #6520 est en attente et ne retourne pas encore de jobs exécutés. Aucun succès CI n'est annoncé.
- Vercel indique un déploiement de production en cours sur le commit `46bff47189f87effccf1b19ba70e233cf1e11788`, antérieur au snapshot courant. Les logs disponibles s'arrêtent au début de la compilation de production. Le projet est encore indiqué `live: false`.
- La protection SSO est activée. Le seul domaine vérifié listé par l'API des domaines est `pactora-nine.vercel.app` ; aucun domaine personnalisé acheté/connecté n'est constaté.
- Aucun test physique sur un modèle d'imprimante donné n'est affirmé.

### Blocages de lancement toujours ouverts

1. Obtenir une CI complète verte sur un SHA courant et stable.
2. Obtenir un build Vercel réussi sur le SHA courant, puis vérifier l'alias de production et l'accès attendu.
3. Ajouter les secrets de production manquants directement dans Vercel ; ne jamais les transmettre dans une conversation.
4. Confirmer le fournisseur transactionnel d'e-mails, ses domaines d'envoi et ses tests en staging.
5. Ajouter et vérifier le domaine personnalisé après son achat par un adulte responsable.
6. Effectuer une recette E2E avec plusieurs organisations et rôles, puis tester sauvegarde et restauration.
7. Faire les vérifications juridiques, fiscales et comptables locales avant commercialisation.

**Règle de mesure :** ces commits augmentent le périmètre livré, mais ne justifient pas de recalculer mécaniquement le pourcentage global de 63 % de l'audit du 26 décembre. Un nouveau pourcentage exige une nouvelle grille complète et des validations actualisées.


## Bloc interface workspace — 28 décembre 2026

Commit d'interface : `4ffef7c71a783f4502c9464f57e339acf954cb2f`.

### Ajustements livrés sur main

- Harmonisation visuelle de l'espace de travail autour des tons minéraux PACTORA : ivoire, argile et sauge ; pas de remplacement de la marque ni de dérive vers une palette générique.
- Hiérarchie de navigation clarifiée : groupes, libellés, état actif mieux lisible, repère latéral discret et retours d'interaction.
- Barre supérieure plus calme : fil d'Ariane, actions et verre dépoli moins coûteux visuellement.
- Cartes d'organisation, de fichiers et de documents : rayon, contraste, profondeur et survol affinés.
- Cartes de démarrage rendues cohérentes avec le reste du workspace, y compris le thème sombre.
- États de focus clavier renforcés, couleurs système forcées prises en compte, animations neutralisées avec `prefers-reduced-motion`.
- Adaptations étroites : navigation mobile compacte, fil d'Ariane raccourci et cartes empilées.

### Références de conception et décisions

- Les patterns de navigation composable et de dashboard shadcn/ui servent de référence de structure, sans introduire une dépendance supplémentaire ni remplacer les composants PACTORA.
- La checklist officielle Next.js est utilisée comme garde-fou : limiter le JavaScript client, charger les éléments lourds à la demande, préserver les états de chargement/erreur, contrôler accessibilité, sécurité et Core Web Vitals.
- Le flou de la barre persistante a été réduit par rapport à la valeur précédente ; l'effet verre reste contextuel et ne doit pas devenir un coût permanent sur tout l'écran.

Références : https://ui.shadcn.com/blocks/dashboard ; https://ui.shadcn.com/docs/components/base/sidebar ; https://nextjs.org/docs/app/guides/production-checklist

### Validation

- Le commit précédent `3425513682aac6c3ab647df3d8b5051c34981b0a` a une CI complète verte : typecheck, lint, tests unitaires, build production, intégration PostgreSQL et smoke tests Auth/RLS/Storage, plus tests navigateur/accessibilité.
- Le nouveau commit CSS `4ffef7c71a783f4502c9464f57e339acf954cb2f` doit encore obtenir sa propre CI ; le résultat du commit précédent ne vaut pas validation de ce changement.
- Aucun nouveau déploiement n'a été déclenché pendant ce bloc. Le dernier déploiement production observé est antérieur au HEAD de `main` ; il ne valide donc pas cette interface.


## Bloc navigation intelligente et cohérence de marque — 28 décembre 2026

### Livré sur `main`

- Recherche de navigation enrichie avec des synonymes métier : les modules peuvent être retrouvés par leur vocabulaire d'usage, pas seulement par leur intitulé exact.
- Normalisation des accents et de la casse : « tresorerie » retrouve « Trésorerie », « grand livre » retrouve la comptabilité, etc.
- Raccourci clavier `/` pour placer le focus dans la recherche de navigation, sans intercepter la frappe lorsqu'un champ, un éditeur ou une boîte de dialogue est actif.
- La touche Échap efface la recherche en cours ; le compteur de résultats reste annoncé par une région de statut.
- Tests unitaires dédiés : accents, synonymes, phrases composées, absence de résultat et requête vide.
- Harmonisation du workspace avec les dégradés violet → bleu du symbole officiel PACTORA, en conservant des surfaces neutres et une distinction claire entre thème clair et thème sombre.
- Réduction du flou permanent sur la barre et la navigation ; sur mobile, le flou est supprimé pour limiter le coût de rendu.
- États actifs, survol, focus clavier, cartes de démarrage et repères d'organisation alignés sur la palette officielle.

### Commits

- `8c053f4930a35b13c82e697ceea715d62013320e` — recherche et accès clavier.
- `618ac2eadd60910e3c562bf830dc6d831f23b7a0` — utilitaires de recherche normalisée.
- `71fc6c469cd44e97555b37de080774ebd2cb122f` — tests de recherche.
- `9ab4348d8c4e57f7259229b476fe82dd7b7ee348` — identité violet-bleu sur le workspace.

### Recherche appliquée

- Modèles de sidebar composable, navigation groupée, état actif et recherche filtrée : https://ui.shadcn.com/docs/components/base/sidebar et https://ui.shadcn.com/blocks/dashboard
- Recommandations Next.js pour limiter le JavaScript client, exploiter les composants serveur, le chargement différé et vérifier les Core Web Vitals : https://nextjs.org/docs/app/guides/production-checklist
- Aucun composant complet tiers n'a été copié aveuglément : les patterns sont adaptés aux composants, rôles et routes existants de PACTORA.

### Validation et limites

- Les exécutions CI déclenchées par les commits intermédiaires ont été annulées au fur et à mesure des nouveaux pushs. Le run associé au dernier commit de code observé doit être vérifié sur le SHA courant ; les tests ajoutés ne sont pas déclarés verts avant leur exécution complète.
- Pas de nouveau déploiement manuel déclenché. Les déploiements Git automatiques observés sont encore en file d'attente ; le dernier déploiement prêt connu ne correspond pas à ce HEAD.
- Le raccourci de recherche a un test manuel à compléter dans le navigateur, notamment avec lecteur d'écran et navigation mobile.

## Bloc cohérence de marque — 28 décembre 2026

- Correction du rendu Open Graph : la valeur Satori `alignItems: "end"` a été remplacée par `"flex-end"` (commit `11e57af1`). Les échecs du navigateur provenaient de la génération de l'image sociale, pas du formulaire d'authentification.
- L'arrière-plan Liquid Glass de l'authentification a été réaligné sur le violet/bleu (commit `a7d10be7`).
- Consolidation finale des tokens publics, authentification et workspace sur les couleurs du symbole : violet `#7428F7`, indigo `#572BF2`, bleu `#0550E8`.
- Les cartes de travail et formulaires restent opaques ; le verre et la réfraction sont conservés sur la couche de navigation et l'écran d'accès.
- Références de conception : Apple Human Interface Guidelines — Materials et Adopting Liquid Glass ; W3C technique WCAG pour `prefers-reduced-motion`.
- Validation en attente : CI sur le HEAD courant et vérification du rendu déployé. Aucun résultat de build n'est présumé.

### Contrats de marque et manifeste installable

- Le manifeste PWA reprend le fond clair neutre et la couleur principale officielle `#572BF2`.
- Les tests de contrat protègent désormais les trois tokens `#7428F7`, `#572BF2`, `#0550E8`, les surfaces d'authentification, et la valeur Satori `flex-end` de l'image sociale.
- Ces assertions évitent une régression silencieuse entre le logo, le site public, l'écran d'accès, l'application installée et les images de partage.

### Finition visuelle de la vitrine et micro-interactions

- Remplacement des glyphes Unicode approximatifs dans la prévisualisation du workspace par cinq icônes SVG dédiées (vue d'ensemble, documents, facturation, contacts, contrats).
- Activation de l'animation d'arrivée du symbole officiel sur l'en-tête public et l'en-tête d'authentification ; l'animation existante est neutralisée lorsque `prefers-reduced-motion` est actif.
- Les composants de mouvement et de visualisation utilisent désormais l'indigo officiel comme accent par défaut, au lieu de l'ancien rouge.
- Contrats de tests ajoutés pour verrouiller les icônes SVG, l'animation accessible et l'accent des composants de mouvement.

## Bloc cohérence des sorties facture et reçu — 28 décembre 2026

- Correction de l'aperçu PDF du centre de sortie : il affiche maintenant les mêmes informations de destinataire (nom et coordonnées) et la même échéance que le ticket visible et le rendu ESC/POS.
- Les trois sorties (aperçu du ticket, impression directe USB/série et aperçu du centre PDF) ne doivent plus diverger sur ces informations métier.
- Ajout d'un test de contrat qui exige ces champs dans les deux rendus visuels et dans le moteur d'impression directe.
- Limite restante : aucun essai physique ne peut être déclaré sans imprimante connectée ; le test matériel doit être effectué sur le poste équipé.

## Bloc sécurité des formulaires publics — 28 décembre 2026

- Revue des routes publiques dynamiques : `/f/[slug]` et `/f/[slug]/results` servent les formulaires d'organisation et leurs résultats agrégés à partir d'un slug non devinable.
- Découverte : le service worker excluait déjà `/f/` de son interception, mais la politique HTTP de `next.config.ts` n'appliquait pas encore explicitement `no-store` à ces pages.
- Correction : ajout de `Cache-Control: private, no-store, max-age=0` et `Referrer-Policy: no-referrer` sur `/f/:path*`.
- Test de contrat ajouté pour empêcher la régression.
- Les résultats publics restent visibles selon le réglage du formulaire ; aucune modification des permissions SQL ou de la visibilité métier n'a été faite.
- Référence : documentation officielle Next.js sur les motifs de chemins et les en-têtes ; OWASP recommande `no-store` pour les réponses sensibles et rappelle que les mécanismes Cache API nécessitent une exclusion explicite.
- Validation CI sur le commit : en attente après push.

## Bloc comptabilité — tests de rejeu idempotent des journaux — 28 décembre 2026

- Revue du pipeline de comptabilisation automatique et de la fonction `post_accounting_journal`.
- Ajout au scénario d'intégration `scripts/db-integration/accounting-completion.sql` d'un contrôle de rejeu : une seconde soumission avec la même clé et le même contenu doit retourner le journal initial sans créer de lignes supplémentaires.
- Ajout d'un contrôle négatif : réutiliser une clé avec un montant et un libellé différents doit être rejeté (`23505`) et ne doit pas créer de second journal.
- Le scénario couvre la propriété d'idempotence côté base, en complément de l'unicité du pont `accounting_source_postings`.
- Validation runtime PostgreSQL : non exécutée dans cette session ; le test est ajouté au scénario d'intégration et devra être exécuté sur la base de test avant publication.
- Référence technique : Supabase documente les fonctions Postgres pour les opérations transactionnelles ; OWASP recommande la séparation des contextes locataires et le contrôle au niveau de la donnée.

## Bloc finition visuelle — contraste des métadonnées de navigation — 28 décembre 2026

- Audit des petites étiquettes de navigation, du fil d'Ariane et des groupes de modules dans le thème clair et le thème sombre.
- Plusieurs gris hérités du refresh visuel étaient sous le seuil WCAG AA de 4,5:1 pour du texte courant (notamment le gris de fil d'Ariane #9696AA sur fond clair).
- Ajustement des gris de métadonnées vers #6F6D86 en thème clair et #AAA8C2 en thème sombre.
- Assombrissement du texte du statut de sécurité en thème clair (#32734F), en conservant le vert sémantique et son équivalent accessible en thème sombre.
- Ajout de tests de contraste calculant le ratio WCAG à partir des couleurs retenues.
- Correction limitée aux libellés de navigation et au statut ; elle conserve les surfaces neutres, le violet/indigo/bleu de marque et les animations adaptées à prefers-reduced-motion.
- Références : WCAG 2.2, critère 1.4.3 ; recommandations Apple sur les matériaux et la hiérarchie visuelle.
- Validation CI après push : en attente.

## Bloc ergonomie tactile et navigation — 28 décembre 2026

- Uniformisation des zones d'activation de la navigation : liens de modules, en-têtes repliables et champ de recherche à 44 px minimum.
- Sur petit écran, liens et en-têtes de groupes passent à 46 px pour faciliter l'utilisation au doigt.
- Le bouton d'effacement de recherche passe de 25 × 25 px à 36 × 36 px, sans agrandir exagérément le champ.
- La correction est ajoutée au système visuel chargé après les anciennes feuilles CSS, afin d'éviter qu'une règle historique ne la neutralise.
- Tests de contrat ajoutés pour verrouiller ces dimensions et le breakpoint mobile.
- Référence : WCAG 2.2, critère 2.5.8 (cible minimum 24 × 24 CSS px) ; le choix de 44–46 px est une marge ergonomique supplémentaire, non une obligation AA. Voir https://www.w3.org/TR/WCAG22/.
- Validation CI : déclenchée sur le nouveau commit, résultat à confirmer.

## Bloc calendrier métier et ergonomie des registres financiers — 28 décembre 2026

### Livré sur main

- Création de `src/lib/date-in-time-zone.ts` pour calculer une date métier `YYYY-MM-DD` à partir du fuseau IANA de l'organisation, plutôt que du fuseau UTC du serveur.
- Le formulaire d'écriture comptable utilise maintenant le fuseau de l'organisation ; le chargement de l'organisation inclut son champ `timezone`.
- Les modules Budgets et Dépenses utilisent le même helper, en remplacement de leurs formatages `Intl.DateTimeFormat` dupliqués.
- Tests unitaires couvrant le changement de jour entre UTC, `America/Los_Angeles`, `Africa/Ouagadougou` et `Asia/Tokyo`, ainsi que les dates et fuseaux invalides.
- Les registres budgétaires, de dépenses et comptables gardent leurs colonnes lisibles sur petit écran via un défilement horizontal contrôlé, sans écraser les données.
- Les en-têtes des tableaux restent visibles pendant le défilement ; les barres de défilement et états de focus utilisent l'accent du workspace.
- Les modules Comptabilité, Budgets et Dépenses utilisent maintenant les accents officiels violet → bleu, avec adaptation du thème sombre et des préférences de mouvement réduit.

### Recherche appliquée

- MDN confirme l'usage de `Intl.DateTimeFormat` et `formatToParts()` pour extraire les éléments calendaires dans un fuseau nommé : https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/formatToParts
- Le guide Chrome Modern Web Guidance recommande de préserver la structure sémantique des tableaux, le contexte des en-têtes et une adaptation responsive sans compresser les colonnes : https://developer.chrome.com/docs/modern-web-guidance/guides/ui-atoms/responsive-table
- Les styles sont adaptés aux composants existants PACTORA ; aucune bibliothèque UI supplémentaire n'est ajoutée.

### Validation et limites

- Les tests unitaires sont ajoutés, mais doivent encore être confirmés par le workflow CI du SHA courant.
- Le helper suppose que le fuseau IANA enregistré sur l'organisation est valide ; une valeur invalide provoquera une erreur explicite plutôt qu'une date silencieusement erronée.
- La recette visuelle réelle reste à faire sur petits écrans et sur le build déployé.


## Bloc stabilisation CI et préparation du domaine — 28 décembre 2026

### Correction CI livrée sur main

- Le workflow a révélé un échec ESLint isolé dans `tests/browser/demo.spec.ts` : la variable locale `module` entrait en conflit avec la règle Next.js `@next/next/no-assign-module-variable`.
- Renommage en `workspaceModule` sans modifier les scénarios Playwright ni les données de démonstration.
- Commit correctif : `b4329ea2e4d0930794f3cec9a2ed22dc3e4dd671`.
- Sur le run qui a révélé l'anomalie, les migrations PostgreSQL, les tests d'intégration SQL et le typecheck ont réussi ; ESLint a échoué sur cette seule erreur. Les tests unitaires et le build ont été ignorés par arrêt anticipé du job.
- Le workflow a été relancé sur des commits plus récents de `main`. Le résultat complet doit être confirmé sur le SHA courant ; aucune réussite globale n'est présumée ici.

### Recherche et disponibilité du domaine

- Vérification en lecture seule via le registre utilisé par Vercel le 28 décembre 2026 : `pactora.net` est indiqué disponible, non premium, à 13,50 USD pour un an ; le renouvellement affiché est également de 13,50 USD.
- `pactora.com`, `pactora.io` et `pactora.app` sont indiqués indisponibles dans la même vérification.
- Ce résultat ne réserve pas le domaine et peut changer ; refaire la vérification au moment de l'enregistrement.
- Le domaine n'est pas encore acheté ni rattaché au projet. Aucun achat ni aucune modification DNS n'a été effectué.

### État Vercel observé

- Le dernier déploiement de production observé sur le SHA `e7d006d5` est passé à l'état `READY`.
- Le HEAD GitHub a depuis avancé au-delà de ce SHA ; le dernier commit doit encore obtenir son propre déploiement validé.
- Le projet indique toujours `live: false` et la protection SSO est activée pour les previews. Aucun changement de protection ni publication publique n'a été effectué.
- Après acquisition du domaine par le titulaire responsable, ajouter `pactora.net` et `www.pactora.net` au projet, appliquer exactement les valeurs DNS affichées par Vercel, puis vérifier le certificat TLS. Ne pas remplacer les enregistrements MX/TXT existants sans les sauvegarder.


## Bloc cohérence de marque et cascade CSS — 28 décembre 2026

- Audit de la cascade réelle : les feuilles chargées après `globals.css` contenaient des règles finales graphite/rouge qui remplaçaient les couleurs violet-indigo-bleu déjà présentes dans les styles de base.
- Harmonisation de la vitrine, de l'authentification, de la démonstration, des modules financiers, du workspace et du catalogue de fonctionnalités autour des tokens officiels `#7428F7`, `#572BF2` et `#0550E8`.
- Le thème sombre utilise des variantes lavande lisibles et conserve des surfaces graphite neutres ; les couleurs sémantiques de succès, avertissement et erreur restent distinctes des couleurs de marque.
- Correction d'une propriété CSS auto-référente dans le catalogue de fonctionnalités : `--features-accent:var(--features-accent)` est remplacée par un fallback explicite vers le token de marque.
- La couleur de thème de l'application installable et les anneaux de focus suivent désormais l'accent de marque.
- Renforcement des tests de contrat pour empêcher le retour d'une cascade rouge contradictoire et vérifier les tokens finaux réellement chargés.
- Références de méthode : WCAG 2.2, critère 1.4.3 (contraste minimum 4,5:1 pour le texte courant) ; documentation Next.js sur l'ordre et la fusion des métadonnées.
- Validation CI sur le nouveau commit : à confirmer ; aucune réussite globale n'est présumée.

## Bloc UX — recherche de commandes et navigation (29 décembre 2026)

Le dépôt a été relu avant modification : la palette de commandes existante est conservée (pas de remplacement par une dépendance externe), et sa logique de recherche est désormais partagée avec le moteur de normalisation déjà utilisé par la navigation latérale.

- Recherche de commandes insensible aux accents et à la casse : « tresorerie » retrouve « Trésorerie », « depenses » retrouve « Dépenses ».
- Tous les mots saisis doivent correspondre à un même item, ce qui évite les résultats trop larges.
- Classement déterministe : les correspondances dans le libellé passent avant celles des mots-clés.
- Échap efface d'abord la recherche, puis ferme la palette lorsque le champ est vide ; l'événement ne ferme plus des interfaces sans rapport lorsque la palette est fermée.
- Le champ expose le rôle combobox, la relation au listbox, l'option active et une annonce du nombre de résultats pour les technologies d'assistance.
- Tests unitaires ajoutés pour les accents, les requêtes multi-mots, les non-correspondances et le classement.

Référence UX étudiée : documentation shadcn/ui Command et Dialog, notamment le modèle clavier, le focus actif annoncé via `aria-activedescendant`, les groupes et le retour du focus après fermeture. Le projet garde son implémentation légère actuelle au lieu d'ajouter une dépendance simplement pour reproduire ces comportements.

**Validation :** les changements sont poussés sur `main`. La CI du SHA courant doit être vérifiée après exécution ; aucune réussite de tests n'est déclarée à ce stade.

## Bloc interface — synthèse de l’espace organisation (29 décembre 2026)

La page d’accueil d’une organisation présente maintenant trois repères visibles immédiatement après son en-tête :

- nombre exact de contacts actifs, avec lien vers le carnet ;
- volume exact de documents créés sur les six derniers mois, avec lien vers la signature d’activité ;
- progression réelle des étapes de mise en place, avec une barre accessible.

Les cartes ne fabriquent pas de chiffres : si les données de contacts ou d’activité sont indisponibles, l’interface affiche un tiret et un libellé explicite au lieu de présenter zéro comme une valeur réelle. Les cartes utilisent les variables de surface et de contraste du workspace, restent sobres, passent en deux colonnes puis une colonne sur les petits écrans, et respectent `prefers-reduced-motion`.

Cette évolution complète la palette de commandes et la recherche sans introduire de dépendance UI supplémentaire. Les motifs d’interface sont inspirés des principes de hiérarchie, de regroupement et de navigation clavier documentés par shadcn/ui, adaptés aux composants existants de PACTORA.

**Validation :** modifications présentes sur `main`. Le run CI du dernier SHA doit encore terminer ; aucune validation de build, de tests ou de rendu navigateur n'est revendiquée avant le résultat.


## Bloc finition visuelle du tableau de bord — 29 décembre 2026

### Réalisation

- Ajout de `src/app/workspace-dashboard-finish.css`, une couche de finition dédiée à l’accueil d’organisation, chargée après les feuilles de style existantes pour éviter que les anciennes règles ne l’écrasent.
- Mise en place d’une hiérarchie visuelle plus nette : en-tête d’organisation, trois cartes de repères, progression de configuration, actions rapides, puis sections métier.
- Les cartes de contacts, documents et configuration disposent maintenant d’une hauteur, d’une typographie, d’un contraste et d’un comportement au survol cohérents ; les chiffres restent tabulaires et les erreurs de données continuent d’afficher un état indisponible plutôt qu’un faux zéro.
- Harmonisation des surfaces claires et sombres, des bordures, des ombres légères et des accents violet-indigo-bleu. Pas de néon, pas de grands effets décoratifs, pas de transparence derrière les formulaires ou les données financières.
- Adaptation du tableau de bord aux écrans intermédiaires et mobiles : grille des repères réorganisée, sections moins denses, commandes conservées accessibles et animations désactivées lorsque l’utilisateur demande une réduction du mouvement.
- Aucun changement aux calculs financiers, aux requêtes Supabase, aux rôles ou aux autorisations : ce bloc est strictement une finition de présentation.

### Fichiers et commits

- `src/app/workspace-dashboard-finish.css` — nouvelle couche de style du tableau de bord.
- `src/app/layout.tsx` — chargement de cette couche en dernier.
- Commits : `a48943f6d7a597bcb9f7b25ee4be12ebdd0e6489` et `2d2bf87eac692ab81ccab5e735c59e75378dddb7`.

### Validation à acquérir

- Vérifier le workflow CI déclenché sur le dernier SHA, puis corriger tout échec.
- Contrôler le rendu réel sur grands écrans, tablette et mobile, en thèmes clair et sombre, avec données présentes, vides et en erreur.
- Confirmer que les styles chargés en dernier ne créent pas de régression dans les pages de modules partageant les classes communes.

Aucun déploiement de production n’a été déclenché par ce bloc.


## Bloc fiabilité financière — calcul isolé de PACTORA Pulse (29 décembre 2026)

### Réalisation sur `main`

- Extraction du calcul de santé opérationnelle dans `src/lib/workspace-pulse.ts`, au lieu de conserver une logique financière longue directement dans la page serveur.
- Calculs conservés en `BigInt` sur les unités monétaires mineures : pas de conversion intermédiaire en nombres flottants pour les soldes, créances, paiements, avoirs, remboursements ou pipeline pondéré.
- Isolement strict par devise de l’organisation pour les comptes, soldes, factures et opportunités.
- Correction d'une incohérence : une opportunité libellée dans une autre devise ne compte plus comme pipeline disponible et ne peut plus influencer le score de la devise affichée.
- L'indicateur du nombre d'opportunités affiché correspond maintenant au même périmètre de devise que le montant du pipeline.
- Le tableau de bord conserve ses contrôles d'erreur et de volume maximal avant d'afficher le calcul ; aucune donnée partielle n'est transformée en score.

### Tests ajoutés

`src/lib/workspace-pulse.test.ts` couvre :
- séparation des devises et filtrage des comptes ;
- calcul net après paiements, avoirs et remboursements ;
- créances échues et non échues ;
- montants supérieurs à la limite de précision sûre de JavaScript ;
- factures soldées ou dont le solde est nul/négatif ;
- absence de récompense artificielle liée à un pipeline uniquement dans une devise étrangère.

### Recherche de référence

- La documentation Supabase rappelle que l'isolation multi-tenant doit être appliquée au niveau de la base via RLS, et que les politiques doivent être testées explicitement : https://supabase.com/docs/guides/database/postgres/row-level-security
- La documentation Supabase sur la sécurité de production rappelle qu'une table exposée sans RLS ni politiques adaptées peut exposer les données : https://supabase.com/docs/guides/security/production-checklist

Cette évolution ne remplace pas les politiques RLS déjà présentes : elle renforce la fiabilité du calcul d'interface. Elle ne constitue pas un audit comptable ni une validation des soldes réels.

### Validation

- Modifications poussées directement sur `main`.
- CI du SHA courant : en attente de démarrage/retour au dernier contrôle ; tests non déclarés réussis.
- Contrôle navigateur avec données réelles, devises multiples et comptes de démonstration : encore requis.
- Le statut Vercel signale toujours une limite de création/build côté compte ; aucun déploiement de production n'a été déclenché par ce bloc.


## Bloc recherche navigation et correction de régression — 29 décembre 2026

### Réalisation sur `main`

- Centralisation du vocabulaire français de recherche des modules et extension des synonymes métier et créatifs.
- Recherche multi-termes : chaque mot saisi doit pouvoir correspondre au libellé ou à un alias, même si l'utilisateur omet les accents ou certains mots de liaison.
- Correction d'une régression détectée dans le découpage des termes : l'expression régulière traitait l'antislash comme un caractère littéral au lieu de séparer sur les espaces. Le correctif rétablit la tokenisation attendue ; le test existant sur les recherches partielles multi-mots couvre ce cas.
- Le contrôle CI du commit précédent a révélé un test de contrat visuel trop large : il inspectait toute la feuille globale, y compris des styles historiques qui ne s'appliquent pas à la vitrine. Le contrat a été recentré sur les styles de la vitrine dans un commit ultérieur.

### Références de méthode

- Playwright recommande l'intégration de scans axe-core aux tests navigateur pour détecter notamment les problèmes de contraste, d'étiquetage et de structure : https://playwright.dev/docs/accessibility-testing
- WCAG 2.2 demande que les contenus puissent se réorganiser à 320 pixels CSS sans perte d'information ni défilement horizontal général : https://www.w3.org/WAI/WCAG22/Understanding/reflow

### Validation

- Correctif de tokenisation poussé sur `main` : `7f6a46adc49433e36ca7007c7aa6eca48dc85220`.
- Le run déclenché sur le SHA précédent avait révélé une régression de recherche multi-termes ; le run du correctif est en attente de résultat au moment de cette mise à jour.
- Aucun déploiement de production déclenché.


## Bloc navigation mobile et clavier — 29 décembre 2026

- Vérification du comportement mobile : le menu principal est bien le conteneur `details.workspace-nav-disclosure` qui enveloppe les groupes ; le sélecteur initial était donc correct et a été conservé après revue du DOM réel.
- Fermeture du menu mobile après sélection d'un lien via ce conteneur réel.
- Ajout de la fermeture au clavier avec `Escape` : le groupe interne ouvert se ferme d'abord ; si aucun groupe interne n'est ouvert, le panneau de navigation mobile se ferme. Le focus revient au `summary` correspondant.
- Conservation du comportement natif HTML `details/summary`, sans introduire un faux rôle ARIA `menu`, et maintien des liens Next.js pour la navigation côté client.
- Références : WAI-ARIA Authoring Practices, Disclosure Pattern et exemple de navigation par divulgation ; documentation Next.js sur `Link` et la navigation App Router.
- Validation automatisée : les changements précédents sur les surfaces publiques (commit `fa3346d`) ont passé les trois groupes CI. Le correctif navigation est soumis à une nouvelle exécution CI ; aucune réussite n'est déclarée avant la fin de celle-ci.


## Ajustement du clavier de recherche mobile — 29 décembre 2026

- Correction d'un conflit de propagation clavier : lorsque le champ de recherche contient du texte, le premier appui sur `Escape` efface maintenant la recherche sans fermer simultanément le panneau de navigation.
- Le second appui, lorsque le champ est vide, reste disponible pour fermer le groupe ou le panneau de navigation et replacer le focus sur son contrôle de divulgation.
- Référence W3C : le modèle de navigation par divulgation recommande de fermer le panneau avec `Escape` et de replacer le focus sur son déclencheur ; la recherche doit toutefois pouvoir être effacée sans déclencher cette fermeture au même appui : https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/
- Référence responsive : WCAG 2.2, critère 1.4.10, vérification du reflow à 320 pixels CSS : https://www.w3.org/WAI/WCAG22/Understanding/reflow
- Commit : `bdfba38427a72e26fc57baacee91a0566e6e90af`.
- Validation CI de ce commit : à vérifier ; aucun succès n'est présumé.


## Finition du rail transversal des modules — 29 décembre 2026

### Réalisation sur `main`

- Remplacement des glyphes typographiques hétérogènes par huit icônes SVG dessinées dans le langage linéaire déjà utilisé par la navigation principale.
- Les icônes sont décoratives pour les technologies d'assistance ; les liens conservent leurs libellés visibles et leur état de page courant.
- Refonte de la grille du rail : quatre colonnes sur grand écran, deux sur tablette et mobile, puis une colonne sous 350 px pour éviter les libellés écrasés.
- Amélioration des surfaces, du contraste, de l'état actif, du focus clavier et du survol, en réutilisant les variables de thème PACTORA plutôt que d'ajouter une dépendance d'icônes.
- Respect de `prefers-reduced-motion` et prise en charge des couleurs forcées.

### Recherche de référence

- WCAG 2.2 : les fonctions doivent rester utilisables au clavier (critère 2.1.1) et les cibles tactiles doivent respecter la taille minimale ou les exceptions prévues (critère 2.5.8) : https://www.w3.org/TR/WCAG22/
- Cette finition garde les liens de navigation comme liens natifs ; elle n'imite pas un menu applicatif ARIA lorsqu'il s'agit d'une navigation de pages.

### Fichiers et commits

- `src/app/app/workspace-module-rail.tsx` — icônes SVG cohérentes et liens conservés.
- `src/app/app/workspace-module-rail.module.css` — grille responsive, états visuels, focus et thèmes.
- Commits : `d81174bca9b4866d2f6168b1f23970538aa43a19` et `4f1983e62e3b42667846e34870b06312f56e3fe3`.

### Validation à acquérir

- CI déclenchée sur le dernier SHA : statut à contrôler.
- Revue navigateur réelle à 320 px, 375 px, tablette et bureau, en thèmes clair et sombre.
- Vérifier le rail sur chaque parcours qui l'affiche ; aucune validation visuelle en navigateur n'est déclarée dans ce bloc.
- Aucun déploiement de production déclenché.


## Bloc UX analytics accessible — 29 décembre 2026

### Livrables intégrés sur `main`

- Le Studio analytique propose maintenant une commande explicite « Afficher les données détaillées » sous le graphique.
- Le tableau expose les mêmes données que les visualisations : période, ventes documentées, charges enregistrées, nombre de documents et nombre de dépenses.
- Le contrôle expose son état avec `aria-expanded`, relie la zone au bouton avec `aria-controls`, et reste utilisable au clavier avec un indicateur de focus visible.
- Le tableau utilise des en-têtes de colonnes et de lignes explicites, des nombres alignés et des libellés de période. Sur petit écran, son conteneur permet le défilement horizontal sans déformer le tableau.
- L'affichage du tableau est facultatif : il ne surcharge pas le graphique par défaut, mais rend les valeurs précises consultables sans dépendre de la seule représentation visuelle.

### Recherche et critères retenus

Les recommandations de Harvard Digital Accessibility Services et de l'US Web Design System convergent sur des graphiques simples, des titres et descriptions explicites, et une alternative tabulaire pour les données détaillées. La mise en œuvre conserve donc les graphiques existants et ajoute une vue de données HTML sémantique, plutôt que de remplacer le moteur graphique.

- Harvard — Data Visualizations, Charts, and Graphs: https://accessibility.huit.harvard.edu/data-viz-charts-graphs
- US Web Design System — Data visualizations: https://designsystem.digital.gov/components/data-visualizations/
- Next.js — Accessibility and route announcements: https://nextjs.org/docs/14/architecture/accessibility

### Validation et limites

- Modifications effectuées directement sur `main` dans `analytics-studio.tsx` et `analytics.css`.
- Les contrôles CI du nouveau SHA doivent encore être vérifiés avant de déclarer le bloc validé.
- Aucun résultat de test local, de test navigateur ou de recette Supabase n'est revendiqué pour cette modification.
- Ce bloc améliore l'accessibilité et l'accès aux chiffres détaillés ; il ne constitue pas une validation comptable des données ni une recette complète du module analytique.


## Correction sémantique du champ de recherche de navigation — 29 décembre 2026

- Le bouton « Effacer la recherche » est maintenant un élément frère du champ, et non un descendant de son élément `label`.
- Le champ dispose d'un identifiant généré avec `useId` et d'un `label` explicitement associé. Le nom accessible ne dépend donc pas du placeholder.
- Le bouton de remise à zéro conserve son nom accessible et son comportement ; le raccourci clavier `/`, la recherche accent-insensible, les alias et la fermeture par `Escape` sont préservés.
- Référence normative pratique : MDN déconseille de placer un bouton ou un lien à l'intérieur d'un `label`, car cela rend l'activation du contrôle ambiguë : https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/label
- Références complémentaires : W3C WAI sur les libellés de formulaires et les noms accessibles : https://www.w3.org/WAI/tutorials/forms/labels/ et https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/
- Commit : `08c14ac9fb98e1670e584807aca41ee85381d249`.
- CI déclenchée sur ce SHA : run #6956 en attente au moment de la mise à jour. La correction n'est pas déclarée testée tant que le run n'a pas terminé.

## Bloc responsive du chrome mobile — 29 décembre 2026

### Livré sur `main`

- La barre globale du workspace passe en grille à une colonne sous 680 px : le fil d'Ariane et les actions ne se disputent plus la même ligne étroite.
- Les segments de contexte et de page active sont bornés et tronqués proprement, sans pousser la fenêtre hors écran.
- Les actions globales peuvent revenir à la ligne ; sur les écrans de 380 px et moins, elles s'alignent à gauche avec des cibles tactiles d'au moins 40 px.
- La navigation des modules ouverte est contenue dans une zone défilante de hauteur limitée, avec inertie tactile et confinement du défilement.
- Ajout de tests de contrat pour la barre globale, le fil d'Ariane, la navigation tactile et le breakpoint très étroit.

### Recherche utilisée

- W3C WCAG 2.2 — Reflow : le contenu courant doit se réorganiser à 320 CSS px ; les tableaux et grilles qui ont réellement besoin de deux dimensions peuvent conserver un défilement dédié : https://www.w3.org/WAI/WCAG22/Understanding/reflow
- W3C — techniques CSS Flexbox et Grid pour réorganiser les zones au lieu de forcer le défilement horizontal : https://www.w3.org/WAI/WCAG21/Techniques/css/C31 et https://www.w3.org/WAI/WCAG21/Techniques/css/C32

### Validation

- CSS livré dans `src/app/workspace-visual-refresh.css`.
- Test de contrat livré dans `src/app/workspace-mobile-shell.test.ts`.
- La vérification visuelle réelle sur appareils et navigateurs reste à effectuer ; le test de contrat ne remplace pas une recette à 320/375/768/1440 px.
- La CI du SHA courant doit terminer avant de déclarer la phase validée.


## Renforcement du circuit de signature publique — 29 décembre 2026

- Les mutations de signature dessinée sont exécutées depuis l'action serveur Next.js avec le client Supabase privilégié ; le navigateur ne reçoit plus de droit RPC direct sur les fonctions de mutation.
- Les fonctions internes de signature sont réservées au rôle serveur de confiance. La résolution publique du lien reste séparée et disponible pour le parcours anonyme par jeton.
- Le test unitaire de l'action publique utilise maintenant explicitement le client admin pour le RPC et vérifie que le client Supabase de session n'est pas appelé pour cette mutation.
- Le test d'intégration SQL vérifie les droits d'exécution du rôle serveur sur la mutation principale et ses trois helpers internes, en plus de vérifier le refus pour les rôles anon/authenticated.
- Limite : l'exécution réelle de la suite SQL dépend d'une base Supabase locale/intégration avec toutes les migrations appliquées. La CI du SHA courant est en attente ; ce bloc n'est pas déclaré validé en production.

## Phase UX — navigation mobile et accessibilité (29 décembre 2026)

### Changement livré sur `main`

- La navigation mobile conserve désormais ses groupes fonctionnels sous forme de sections repliables au lieu d'aplatir tous les modules dans une seule bande horizontale.
- Le groupe actif reste ouvert ; les autres groupes sont accessibles en un geste et peuvent être parcourus dans une zone à hauteur plafonnée avec défilement vertical.
- Les cibles de navigation mobiles conservent une hauteur minimale de 44 px.
- Les états de focus clavier sont renforcés pour les liens et les en-têtes de groupes.
- Les adaptations respectent le thème sombre, les préférences de mouvement réduit et le mode couleurs forcées.
- Le changement est isolé dans la feuille de cohérence de marque déjà chargée après les feuilles générales ; aucune nouvelle dépendance n'a été ajoutée.

### Contrôle de livraison

- Commit de code : `d36fab7cec87f052ced072bfc835135fa48e5142`.
- Une exécution CI est déclenchée automatiquement par le push ; elle doit être contrôlée sur le SHA exact avant de qualifier ce bloc de validé.
- Le contrôle de statut Vercel sur le HEAD précédant ce changement signalait toujours une limite de création de déploiements (build rate limit). Aucun déploiement forcé ni contournement de quota n'a été lancé.
- Le parcours mobile réel, les tests navigateur et le rendu sur appareils physiques restent à vérifier.

### Effet sur l'estimation produit

Ce correctif améliore un sous-ensemble de l'expérience responsive et de l'accessibilité. Il ne justifie pas à lui seul de relever de façon significative la moyenne produit. La grille des 18 domaines et son estimation globale de 63 % restent inchangées jusqu'à une réévaluation complète, appuyée par des tests et une recette des parcours.

## Correctif clavier de la recherche de modules — 29 décembre 2026

### Livré sur `main`

- Le raccourci `/` n'interrompt plus une composition de texte IME (claviers de langues et méthodes de saisie).
- Le raccourci ne vole plus le focus depuis un champ de formulaire, une zone éditable ou une boîte de dialogue.
- Le contrôle du focus utilise désormais `Element` afin de reconnaître aussi les descendants SVG, et pas uniquement les éléments HTML.
- Un test de contrat protège ces cas, ainsi que le raccourci annoncé, le libellé du champ et les comportements Escape.
- Aucun paquet ni code client supplémentaire n'a été ajouté au-delà de cette garde ciblée.

### Fondement technique

Le WAI-ARIA Authoring Practices Guide recommande les divulgations natives pour les groupes de navigation, avec activation clavier simple par Entrée/Espace, sans imposer les interactions complexes du rôle ARIA menu. Le code conserve les éléments natifs `details/summary`. La checklist Next.js recommande de limiter les composants client et de préserver les optimisations de navigation et de chargement.

Références :
- W3C WAI-ARIA APG — Disclosure : https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/
- W3C WAI-ARIA APG — Disclosure Navigation : https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/
- Next.js — Production checklist : https://nextjs.org/docs/app/guides/production-checklist

### Contrôle

- Code : `191077ad0d3ae5b69ef497abdc02a5781a5d0b65`.
- Test : `4bfe2eef0c791769947ae3ab794660916ce92f0d`.
- CI associée : run `52540833094`, en attente au dernier contrôle ; aucune réussite n'est revendiquée.
- La vérification avec lecteurs d'écran, navigateurs mobiles et IME réels reste nécessaire.

## Activation effective du système visuel du workspace — 29 décembre 2026

### Problème identifié

Quatre feuilles de style déjà présentes dans le dépôt contenaient un système visuel complet (palette violet-indigo-bleu, surfaces, états de navigation, tableaux, formulaires, tableau de bord et adaptations mobiles), mais elles n'étaient pas importées par le layout racine. Leurs tests de contrat vérifiaient les fichiers, sans garantir leur présence dans la cascade réellement servie.

### Correctif livré sur `main`

Le layout racine importe maintenant, dans cet ordre :
1. `workspace-visual-refresh.css` — base visuelle, navigation et états interactifs.
2. `workspace-dashboard-finish.css` — hiérarchie et densité du tableau de bord.
3. `workspace-experience.css` — formulaires, tableaux financiers, comportement mobile et réduction des mouvements.
4. `workspace-brand-final.css` — couche finale de marque, thèmes clair/sombre, focus et couleurs canoniques.

Un test de contrat `workspace-design-system-activation.test.ts` garantit que ces quatre feuilles restent importées et dans cet ordre. Cette correction active du travail visuel existant au lieu de créer une cinquième feuille concurrente.

### Références de conception

- WCAG 2.2, critère 2.5.8 : taille minimale des cibles interactives (24 × 24 CSS px, avec exceptions) : https://www.w3.org/TR/WCAG22/#target-size-minimum
- WCAG 2.2, critère 2.4.11 : visibilité du focus : https://www.w3.org/TR/WCAG22/#focus-not-obscured-minimum

### Contrôle

- Layout activant les styles : commit `24a4b9b900e0f0f84961f8754e5ba99b4fd8aa0e`.
- Test d'activation : commit `10e152b7ad76503b802518817b8483c859ed5615`.
- La compilation, les tests Vitest et le rendu réel en navigateur restent à confirmer par CI ; aucune validation visuelle en production n'est revendiquée.

## Raccourcis du tableau de bord adaptés aux rôles — 29 décembre 2026

### Problèmes corrigés

- Le raccourci Trésorerie était rendu comme un lien actif même pour les rôles sans permission de gestion financière, alors que la navigation principale masquait déjà ces modules.
- Le bouton « Coffre privé » menait en réalité aux documents de l'organisation : son libellé était trompeur.

### Modifications sur `main`

- Le raccourci Trésorerie est maintenant un vrai lien uniquement lorsque `canManageOperations` est vrai.
- Pour les autres rôles, une carte informative non cliquable explique que la trésorerie est réservée aux responsables financiers.
- Le raccourci vers le coffre de fichiers de l'organisation s'appelle maintenant « Documents ».
- Un style distinct, discret et non interactif est appliqué à la carte restreinte.
- Ajout de `organization-dashboard-permissions.test.ts` pour empêcher la régression de ces règles d'interface.

### Référence de conception

Le dashboard-01 de shadcn/ui sépare les cartes de synthèse, la visualisation et le tableau de données ; cette phase conserve cette composition existante et corrige les actions contextuelles plutôt que d'importer une architecture étrangère : https://ui.shadcn.com/blocks/dashboard

### Validation

Commits :
- `c153710486e005a00b1ef7b7ae834870927c7e43` — correction des raccourcis et des libellés.
- `62069a4b9e84d9ad5fd1c590277868965f4be1da` — test de contrat.
- `43337e85213597f09fa46fe7d1b703a17deb8172` — style de l'état restreint.

Tests Vitest, build et rendu navigateur non encore confirmés par CI.

## Mise à jour — 29 décembre 2026 : finition tactile du workspace

Commit : `7255bcc68a90e5e51c1499e1759647b76428ab3c`.

- Les commandes principales de la navigation, le déclencheur de groupes, la déconnexion et les actions de la barre globale passent à une hauteur minimale de 44 px sur les appareils tactiles.
- Le bouton d'effacement de recherche reçoit une zone interactive de 44 × 44 px, un état de survol cohérent avec l'accent officiel et un focus clavier visible.
- Les liens de navigation et la déconnexion ont un retour d'appui discret, sans mouvement lorsque `prefers-reduced-motion` est actif.
- Les surfaces restent neutres ; l'accent violet-indigo reste réservé aux états actifs et aux retours d'interaction.

Références de conception : WCAG 2.2, critère 2.5.8 (minimum 24 × 24 CSS px, avec exceptions) ; recommandations Next.js de limiter les composants client et de vérifier les optimisations en build de production. Sources : https://www.w3.org/TR/WCAG22/#target-size-minimum et https://nextjs.org/docs/app/guides/production-checklist.

Limites : ce commit CSS n'est pas une preuve de conformité WCAG complète. Il reste à mesurer les autres composants et à valider le rendu réel sur appareils et navigateurs. La CI doit être lue sur le SHA exact après le push.

## Phase interface — tableau de bord organisation (29 décembre 2026)

Commits :
- `90002068750a58fcc9d9a59769f321ca81aacbb3` — nouvelle couche de finition visuelle `workspace-dashboard-premium.css`.
- `dbfb46d85fec011ed3084f372ddb6fc0725a9213` — chargement de cette couche après les styles de marque existants.

Travail livré :
- Hiérarchie plus nette de l'en-tête d'organisation, des repères et des cartes de synthèse, sans inventer de chiffres.
- Liste de configuration rendue plus lisible avec étapes, progression, états terminés et liens d'action.
- Raccourcis d'action réorganisés en cartes cohérentes, y compris l'état non cliquable réservé aux rôles sans accès.
- Cartes de contacts, documents récents et indicateurs Pulse harmonisées avec les surfaces PACTORA.
- Mise en page dédiée pour tablette et mobile, gestion des textes longs et des montants, états de statut plus lisibles en clair et en sombre.
- Animations limitées et neutralisées avec `prefers-reduced-motion`.

Recherche et adaptation :
- Le modèle retenu est celui de sections de tableau de bord composables et accessibles présenté par shadcn/ui Blocks : https://ui.shadcn.com/blocks/dashboard.
- Seuls les principes de composition, de densité et de hiérarchie ont été adaptés au code existant ; aucun bloc propriétaire ni dépendance externe n'a été copié.
- Les données continuent d'être produites par les lectures Supabase existantes et les contrôles de rôle déjà présents.

Validation restante :
- Vérifier le rendu sur navigateurs et largeurs réelles, notamment mobile étroit et mode sombre.
- Attendre la CI sur le SHA final, puis corriger toute régression détectée.
- Cette phase améliore le tableau de bord d'organisation ; elle ne signifie pas que tous les modules sont visuellement finalisés ni que le produit est prêt à publier.


## Optimisation du chargement CSS et des éditeurs lourds — 29 décembre 2026

### Diagnostic vérifié

Les cinq feuilles de style propres au workspace étaient importées dans le layout racine, puis quatre d'entre elles étaient aussi déclarées dans le layout `/app`. Leur source représente **54 914 octets non compressés**. L'import racine les rendait nécessaires aux pages publiques et d'authentification, même lorsqu'elles n'utilisaient aucun composant du workspace.

### Correction livrée sur `main`

- Les cinq feuilles `workspace-visual-refresh.css`, `workspace-dashboard-finish.css`, `workspace-experience.css`, `workspace-brand-final.css` et `workspace-dashboard-premium.css` sont chargées uniquement depuis `src/app/app/layout.tsx`.
- Le layout racine ne les importe plus : les pages publiques et d'authentification ne reçoivent plus ces styles dédiés au tableau de bord.
- L'ordre de cascade est explicite et couvert par `workspace-design-system-activation.test.ts`.
- Le contrat de chargement différé couvre désormais OCR Tesseract, extraction PDF, export DOCX, visionneuse PDF, éditeur d'image et éditeur de workflows. Les moteurs restent dans des imports dynamiques au lieu d'entrer dans les imports statiques des pages.

Cette mesure réduit le CSS de route non pertinent et protège les bundles initiaux. Les 54 914 octets représentent la taille source des cinq feuilles, pas une mesure gzip du transfert réseau.

Références techniques : [Next.js — CSS](https://nextjs.org/docs/app/getting-started/css) et [Next.js — Production checklist](https://nextjs.org/docs/app/guides/production-checklist).

### Validation

La CI du SHA précédent `fc8268dcabf6fc881b06e93d7ae556565b1f86d3` a déjà passé audit des dépendances, migrations PostgreSQL, tests de sécurité SQL, TypeScript, lint, tests unitaires et build de production. Les tests Supabase Auth/RLS/Storage et navigateur étaient encore en cours. Le nouveau SHA doit valider cette optimisation et refaire l'ensemble du workflow.


## Phase produit — PACTORA Signal, radar opérationnel explicable (29 décembre 2026)

### Livré sur `main`

- Ajout de `src/lib/workspace-signals.ts`, un moteur de règles déterministes qui transforme les indicateurs déjà calculés par PACTORA Pulse en une courte liste d'actions prioritaires.
- Les signaux couvrent le solde de trésorerie négatif, les créances échues, les créances encore ouvertes, l'absence de compte dans la devise de référence et l'absence d'opportunités CRM dans cette devise.
- Chaque signal contient une explication, une priorité et un lien vers le module source de l'organisation.
- La liste est plafonnée à trois éléments, triée par priorité et limitée aux routes de l'organisation courante.
- Le tableau de bord présente désormais « PACTORA Signal — Les prochaines actions utiles » sous les indicateurs Pulse.
- Le composant ne modifie aucune donnée, n'exécute aucune opération financière et ne prétend pas utiliser une IA. Il fonctionne sans clé API, sans coût d'inférence et sans transmettre de données à un fournisseur externe.
- Ajout de tests unitaires pour les priorités, les cas sans compte, le solde négatif, l'état positif et l'isolation des liens par organisation.
- Styles adaptés au thème clair/sombre, aux écrans étroits et aux préférences de mouvement réduit.

### Recherche et choix produit

- Les tableaux de bord ERPNext documentent des vues intégrées autour de la comptabilité, des créances, des achats, des ventes et des indicateurs d'activité ; PACTORA Signal reprend le principe de pilotage transversal, mais conserve les règles et les routes propres au produit.
- WebLLM est une piste open source Apache-2.0 pour l'inférence dans le navigateur via WebGPU, sans serveur d'inférence ; sa prise en charge du function-calling reste indiquée comme en cours et la disponibilité dépend du navigateur et du matériel. Il ne doit donc pas être utilisé comme unique moteur d'actions critiques.
- Transformers.js est une autre base Apache-2.0 pour les tâches locales de texte, vision et audio, avec WebGPU ou WASM. Le téléchargement initial des modèles, leur licence individuelle et les limites matérielles restent à traiter.
- ERPNext est GPLv3 : ses idées fonctionnelles peuvent être étudiées, mais l'import de son code dans ce SaaS propriétaire nécessiterait une analyse de compatibilité de licence. Aucun code ERPNext n'a été copié.
- Les fonctionnalités de revue contractuelle observées sur `pactora.fr` et de récupération de revenus observées sur `pactora.app` appartiennent à d'autres services portant le même nom ; elles ne prouvent pas une affiliation avec ce dépôt. Elles constituent un risque de confusion de marque à examiner avant le choix définitif du domaine et le lancement commercial.

Références :
- WebLLM : https://github.com/mlc-ai/web-llm
- Transformers.js : https://github.com/huggingface/transformers.js
- ERPNext et licence : https://github.com/frappe/erpnext
- Politique de licence Frappe : https://docs.frappe.io/legal/others/license-and-trademark
- Pactora.fr : https://pactora.fr/
- Pactora.app : https://www.pactora.app/

### Validation et limites

- Commits de code et test : `f841438c53e787ab9da1d157d91caa811162ca54`, `ed2e23c8f83ef594759f9191618e6b6793d34261`, `bff20125632525b151be18b332dbc06fd26d0473`.
- La couche CSS et le présent rapport sont enregistrés dans des commits distincts après le bloc applicatif.
- Les tests, le lint, le typecheck et le build doivent être contrôlés sur le SHA final de cette phase ; aucun résultat vert n'est revendiqué ici.
- Les signaux sont des règles de triage métier, pas un diagnostic comptable ni un conseil financier. Ils ne voient que les lignes déjà chargées par Pulse ; les limites de pagination et de sources restent applicables.


## Phase expérience feedback — historique personnel et suivi des retours (29 décembre 2026)

### Livré sur `main`

- La page Feedback charge les dix derniers retours de l'utilisateur connecté pour l'organisation courante.
- La lecture est filtrée par `organization_id` et `user_id`, et reste soumise à la politique RLS existante qui n'autorise la lecture que de ses propres retours.
- Le formulaire ajoute un historique personnel avec catégorie, note, message, date, page d'origine et état (`new`, `reviewing`, `resolved`, `closed`).
- Après enregistrement, la réponse API renvoie l'identifiant et l'horodatage ; l'entrée apparaît immédiatement dans l'historique sans rechargement.
- Le formulaire gère aussi les réponses JSON illisibles, le compteur de caractères accessible, les messages de succès/erreur et les états d'envoi.
- Mise en page à deux colonnes sur grand écran, empilée sur mobile, palette violet/bleu, focus visible et prise en compte de la réduction des animations.
- Aucun accès aux retours d'autres membres n'est ajouté ; aucune permission de lecture globale ni de triage client n'est accordée.

### Recherche et réutilisation responsable

- Les pages produits de Pactora.fr mettent en avant l'analyse contractuelle, les risques de clauses, les workflows d'équipe et le suivi d'obligations : https://pactora.fr/.
- Pactora.app se concentre sur la détection d'écarts de prix/éligibilité, la récupération de revenus, les motifs d'exception et les worklists : https://www.pactora.app/.
- Ces services sont des homonymes sans affiliation établie avec ce dépôt. Leurs propositions sont utilisées comme points de comparaison produit, pas comme preuve de propriété commune.
- FullCalendar Standard est sous MIT pour l'usage commercial, mais ses extensions Premium sont soumises à une licence commerciale distincte : https://fullcalendar.io/license.
- Tremor Raw propose des composants React de dashboard sous Apache-2.0 : https://github.com/tremorlabs/tremor.
- WebLLM est Apache-2.0 et exécute des modèles dans le navigateur via WebGPU ; la compatibilité dépend du navigateur/matériel et le function-calling est encore annoncé comme en développement : https://github.com/mlc-ai/web-llm.
- Ces bibliothèques sont des candidats de référence. Aucun paquet ni code tiers n'a été ajouté dans cette phase ; l'interface analytique existante reste propriétaire et adaptée au système de design PACTORA.

### Validation

- Commits : `cb87c5c866995f6e6a0e21b9768470c9c979ae87`, `06624acd27a96b029cd30a14cf7dc597bd2a962f`, `cfc94339348d51430b89ab7bd992ae0ca3ff89f9`, `1892e03c3262e45d53a9b99051fcb2339e66ff5e`.
- Le workflow CI du SHA final doit être vérifié avant de revendiquer un passage des tests.
- Les statuts affichés dans l'historique sont ceux retournés par la base ; le traitement opérationnel des retours reste réservé au rôle serveur/administration, et n'est pas fourni par cette page.

## Bloc qualité et positionnement — 29 décembre 2026

### Correctif de production identifié dans la CI

L'analyse des logs CI #6580 a isolé un défaut qui faisait échouer à la fois le build Next.js et les tests navigateur de la page d'accueil : le rendu des images Open Graph / Twitter utilisait une valeur d'alignement non acceptée par le moteur de rendu Satori pendant le pré-rendu des routes `/opengraph-image` et `/twitter-image`.

- Le conteneur des barres illustratives dans `src/app/opengraph-image.tsx` utilise désormais un alignement compatible.
- Les échecs Playwright sur les métadonnées sociales étaient secondaires : la requête de l'image sociale tombait lorsque le serveur Next.js s'arrêtait après l'erreur de pré-rendu.
- Les étapes TypeScript, lint, tests unitaires et intégration PostgreSQL/RLS de ce run étaient vertes ; le build de production et le navigateur échouaient à cause de ce défaut de rendu.
- Correctif poussé directement sur `main` : `1705cf9b69c5aca91fd428a43f8cf7839fb4e293`.
- CI #7270 est lancée sur ce SHA. Elle doit terminer avant que le correctif soit déclaré validé ; aucune réussite n'est revendiquée à ce stade.

### Recherche de collision de marque « Pactora »

La recherche publique a révélé plusieurs usages actifs du nom Pactora qui ne désignent pas notre application :

- `pactora.fr` présente un service d'analyse de contrats, de détection de clauses à risque, de score de risque et de suivi d'obligations.
- `pactora.app` présente un produit de récupération de revenus et de détection d'écarts contractuels/prix.
- `pactora.ca` présente un assistant de réponse aux prospects avec approbation humaine et intégration de canaux de communication.
- `pactoratech.com` présente un concept d'intelligence contrats/appels d'offres.
- GitHub retourne aussi plusieurs dépôts distincts nommés Pactora, dont l'organisation `joinpactora`.

Conséquence produit : ces recherches sont un signal sérieux de risque de confusion de nom et de domaine, pas une conclusion juridique sur la disponibilité de la marque. Avant l'achat d'un nouveau domaine ou un lancement commercial, vérifier les marques déposées dans les territoires ciblés, les classes pertinentes, les sociétés et les droits antérieurs, puis faire valider le nom par un adulte responsable et un conseil compétent. Ne pas acheter automatiquement `pactora.fr`, `pactora.app` ou un domaine voisin déjà utilisé.

### Architecture IA : décision de recherche, sans clé API utilisateur

- WebLLM (`mlc-ai/web-llm`, licence Apache-2.0) démontre l'inférence de modèles open source directement dans le navigateur via WebGPU, sans serveur d'inférence ni clé API personnelle. Le moteur documente aussi le streaming et le function calling, mais indique que ce dernier est encore en évolution.
- Cela rend réaliste un mode local facultatif de PACTOR-AI, avec téléchargement du modèle, indication de compatibilité matérielle et repli gracieux lorsque WebGPU n'est pas disponible. Il ne faut pas promettre des performances uniformes sur les téléphones ou ordinateurs modestes.
- L'agent métier qui lit les données PACTORA doit rester séparé du moteur de langage : outils serveur strictement filtrés par l'organisation et le rôle, données minimales, journalisation, validation de chaque entrée, et confirmation explicite avant toute écriture, envoi, signature ou opération financière.
- La documentation Vercel AI SDK décrit les approbations humaines pour les appels d'outils sensibles. C'est le bon principe de sécurité à reprendre ; le modèle ne doit jamais disposer d'un accès direct libre à Supabase.
- Aucun moteur local n'a été installé dans ce bloc : la décision d'architecture est documentée avant de charger un modèle volumineux dans le bundle de production.

Références consultées :
- https://github.com/mlc-ai/web-llm
- https://github.com/vercel/ai/blob/main/content/docs/03-agents/06-tool-approvals.mdx
- https://www.pactora.fr/
- https://www.pactora.app/
- https://pactora.ca/
- https://pactoratech.com/

### Suite immédiate

1. Vérifier CI #7270 sur le SHA exact et corriger tout échec restant.
2. Faire un audit de collision de marque et de disponibilité juridique avant tout achat de domaine.
3. Concevoir PACTOR-AI en deux couches : modèle local facultatif et outils métier contrôlés côté serveur.
4. Garder l'indice global de progression à réévaluer sur une grille complète ; un correctif de build et une recherche de marché ne suffisent pas à annoncer 80 %.


## Phase qualité produit — analytique accessible et agenda transparent (29 décembre 2026)

### Analytique : correction d'accessibilité

- Les commandes de série « Ventes » et « Charges » exposaient leur état `aria-pressed` à l'envers : l'interface visuelle affichait une série active alors que les technologies d'assistance la recevaient comme inactive.
- Les états pressés correspondent maintenant aux séries réellement visibles.
- Un test de contrat vérifie les deux états pour empêcher une régression.
- Commits : `ebc51658491fc98e7a89ad204f3a81fde70effa0`, `00cf2bf27f4a2564c15cd2d09b74ec088fed284c`.

### Agenda : signalement des résultats incomplets

- Les lectures des tâches, factures, obligations contractuelles et contrats actifs demandent maintenant leur nombre exact, en plus des lignes affichées.
- Une règle dédiée compare ces nombres aux plafonds de lecture : 250 tâches, 250 factures, 500 obligations et 500 contrats.
- Si une source dépasse sa limite, l'agenda affiche un avertissement accessible et visible en thèmes clair et sombre. Il ne laisse plus croire que le calendrier représente nécessairement toutes les échéances.
- Les droits de rôle, filtres d'organisation et plafonds de requête restent inchangés ; aucune donnée supplémentaire n'est exposée aux rôles non autorisés.
- Tests unitaires de la règle de dépassement et test de contrat de l'avertissement.
- Commits : `d56ba6a1ea678d2f37abaea8973a34ea59893bfd`, `045394af838c516b719edc2874bfac21b583abb0`, `6f546ef480cc9e3e4231fba15b6d5fe0b5686a33`, `27b3debd866310617e7dcb7bd970a975fbf85d35`, `d60dc3563adb525ff948325130ecc51a87e349de`, `d91a07e4f5c04f9f159cb8790bb54a4ec813ddf6`.

### Validation

- Tous les commits de cette tranche sont directement sur `main`.
- La CI la plus récente est lancée sur `d91a07e4f5c04f9f159cb8790bb54a4ec813ddf6` (run #7281) ; son résultat complet doit être attendu avant validation.
- Les runs intermédiaires des commits de la tranche ont été remplacés par le dernier run selon la concurrence GitHub Actions ; ils ne constituent pas des échecs de code.
- Aucun déploiement Vercel n'a été déclenché par cette tranche.

### Périmètre restant

- Recette navigateur de l'agenda sur mobile et dans plusieurs fuseaux horaires.
- Tests visuels et d'accessibilité complets de tous les modules, au-delà des contrôles ciblés de cette tranche.
- Validation de la CI finale et vérification de la production avant de réviser le pourcentage global.


## Publication Vercel — diagnostic réel des blocages (29 décembre 2026)

### État vérifié

- Projet Vercel `pactora` : `live=false`; le dernier déploiement de production est en état `ERROR`.
- Le dernier build inspecté s'arrête dans `prebuild` sur `scripts/check-production-env.mjs`. Le message Vercel est explicite : le build est bloqué par le contrôle de configuration de production, avant la compilation Next.js. Ce n'est pas une preuve d'échec du code applicatif.
- La variable de production `NEXT_PUBLIC_SUPABASE_URL` pointe encore vers le projet de développement `iuwnpzmosyoeixdtlbae`.
- `NEXT_PUBLIC_APP_URL` pointe encore vers un hôte `vercel.app`, alors que le contrôle exige un domaine HTTPS personnalisé vérifié.
- Les variables `CRON_SECRET`, `WEBHOOK_ENCRYPTION_KEY` et la clé publique Supabase sont présentes. En revanche, aucune variable serveur `SUPABASE_SECRET_KEY` / `SUPABASE_SERVICE_ROLE_KEY` n'est configurée dans la cible Production.
- Aucun domaine personnalisé n'est attaché au projet. La protection SSO est activée pour les previews.
- Aucun contrôle de sécurité n'a été contourné et aucun déploiement forcé n'a été créé.

### Actions nécessaires avant publication

1. Un adulte responsable doit gérer l'achat et le titulaire du domaine ; le nom « Pactora » présente déjà plusieurs homonymes logiciels et sociétés, donc la recherche de disponibilité d'un domaine ne suffit pas à valider la marque.
2. Créer un projet Supabase distinct pour la production, appliquer et vérifier toutes les migrations, configurer les sauvegardes et les politiques Auth/RLS/Storage.
3. Ajouter dans Vercel les variables de production requises directement dans l'interface sécurisée, sans les transmettre dans le chat ni les committer dans Git.
4. Attacher et vérifier le domaine HTTPS, puis mettre à jour `NEXT_PUBLIC_APP_URL` et les URL de redirection/authentification Supabase.
5. Relancer une validation de production complète et seulement ensuite autoriser le déploiement.

Le contrôle de production reste volontairement actif : le retirer permettrait de publier un SaaS qui utiliserait la base de développement ou des opérations serveur incomplètes.
