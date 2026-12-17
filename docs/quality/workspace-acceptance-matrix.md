# PACTORA — matrice de recette du workspace

> Statut : plan de validation versionné. Une ligne n'est considérée comme validée qu'avec une preuve reproductible (test automatisé, capture de recette ou résultat de contrôle identifié). La présence d'une page ou d'un composant ne vaut pas validation.

## 1. Règles de recette

- Exécuter les scénarios sur une base Supabase jetable, avec au moins deux organisations indépendantes et des comptes de rôles différents.
- Ne jamais utiliser de données clients réelles dans les fixtures ou captures.
- Vérifier les états chargement, vide, erreur et succès. Une erreur de lecture ne doit pas être transformée en zéro, en faux solde ou en donnée de démonstration.
- Contrôler les actions côté serveur et les politiques RLS ; masquer un bouton dans l'interface ne constitue pas une autorisation.
- Rejouer les parcours en thème clair et sombre, avec clavier seul et avec mouvement réduit.
- Pour chaque anomalie, enregistrer la route, le rôle, la taille d'écran, le résultat attendu, le résultat observé et une preuve non sensible.

## 2. Matrice fonctionnelle par espace

| Espace | Parcours nominal à vérifier | Cas limites et erreurs | Contrôle d'accès |
| --- | --- | --- | --- |
| Vue d'ensemble | Chargement des indicateurs, activité récente, accès aux modules | Organisation vide, erreur partielle d'une requête, grand nombre, devise sans décimales | Membre actif uniquement ; indicateurs cohérents avec les données autorisées |
| Trésorerie | Création de compte, solde initial, mouvements entrants/sortants, transfert, archivage | Compte archivé, devise différente, montant nul/invalide, transfert incomplet, erreurs de lecture | Owner/admin/manager selon les règles métier ; isolation stricte par organisation |
| Rapprochement bancaire | Import CSV, aperçu, détection doublon, rapprochement, finalisation, annulation | CSV mal formé, checksum déjà actif, ligne non rapprochée, montant/devise/date divergents, réimport après annulation | Session et lignes visibles uniquement aux rôles autorisés ; preuves importées non modifiables |
| Facturation | Création brouillon, édition, émission, consultation, paiement et remboursement selon règles existantes | Document vide, client archivé, montant élevé, erreur serveur, double soumission | Les permissions d'émission et d'encaissement sont appliquées côté serveur |
| Documents | Bibliothèque, recherche, consultation, version, téléchargement et impression | Fichier absent, accès inter-organisation, lien expiré, type non autorisé, version manquante | Stockage privé ; aucun accès par simple connaissance d'un identifiant |
| Contrats | Création, consultation, statut, échéances et liens associés | Contrat archivé, échéance passée, aperçu distant indisponible, lien malformé | Vérifier lecture/écriture selon rôle et organisation |
| Équipe et paramètres | Invitation, changement de rôle, retrait, réglages organisationnels | Invitation expirée, membre déjà présent, dernier owner, tentative d'auto-élévation | Un membre ne peut pas s'accorder des privilèges ni modifier une autre organisation |
| Journal d'activité | Pagination, catégories, détail d'événement | Aucun événement, page hors limites, métadonnées incomplètes | Lecture réservée aux rôles prévus ; aucune mutation depuis l'interface |

## 3. Matrice de sécurité multi-tenant

Pour chaque table, RPC, Server Action, route API et objet Storage impliqué :

1. Utilisateur anonyme : refus explicite, sans fuite de métadonnées.
2. Utilisateur authentifié sans adhésion : aucune lecture ni mutation.
3. Membre actif de l'organisation A : accès limité aux données de A selon son rôle.
4. Membre de A qui remplace l'identifiant par celui de B : refus, même si l'URL ou le formulaire est modifié.
5. Membre retiré ou invitation en attente : aucun accès métier actif.
6. Viewer : lecture autorisée seulement ; toute mutation refusée côté serveur.
7. Manager : privilèges limités au périmètre métier prévu ; pas d'administration des owners.
8. Owner/admin : opérations d'administration prévues, sans possibilité de contourner les invariants financiers.
9. Requête directe aux RPC et endpoints : mêmes contrôles que l'interface.
10. Fichiers : téléchargement et lecture soumis à une autorisation vérifiée à chaque accès.

Les tests doivent inclure des assertions négatives. Un statut HTTP réussi n'est pas suffisant si la réponse contient des données appartenant à une autre organisation.

## 4. Recette impression et documents

### A4 / PDF
- Vérifier format, marges, en-tête/pied, pagination et répétition éventuelle des en-têtes de tableau.
- Tester un document court, un document multi-page, des descriptions longues et des nombres importants de lignes.
- Vérifier que les totaux ne sont pas séparés des libellés et que les signatures/blocs de notes ne sont pas coupés.

### Thermique 80 mm et 58 mm
- Vérifier largeur CSS réelle, marges, retours à la ligne et absence de débordement horizontal.
- Tester références longues, noms d'organisation, libellés longs, montants XOF sans décimales et devises à unités mineures.
- Vérifier l'alignement des colonnes et la lisibilité en monochrome.
- Confirmer que la simulation d'imprimante, les commandes et les éléments d'interface sont absents du papier.

### Intégrité métier
- Une facture imprimée n'est pas automatiquement un reçu de paiement.
- Un reçu doit provenir d'un paiement réellement enregistré et afficher uniquement ses valeurs persistées.
- L'impression ne recalcule pas les montants et ne crée aucun mouvement financier.
- La sortie imprimée reste disponible sans WebGL, animation ou bibliothèque externe.

## 5. Matrice responsive et accessibilité

Tailles minimales de recette : 320, 360, 390, 430, 768, 1024, 1280 et 1440 px.

- Aucun défilement horizontal global non intentionnel.
- Tableaux denses : stratégie mobile explicite (reflow, scroll local annoncé ou vue alternative).
- Cibles tactiles d'au moins 44 × 44 px lorsque possible.
- Ordre de tabulation cohérent, focus visible et aucun piège clavier.
- Noms accessibles cohérents avec les libellés visibles.
- Contrastes WCAG 2.1 AA pour texte, contrôles et états.
- Messages d'erreur associés aux champs et annoncés aux technologies d'assistance.
- Respect de `prefers-reduced-motion` et `prefers-reduced-transparency`.
- Les informations ne reposent jamais uniquement sur la couleur ou une animation.
- Thème sombre : états désactivés, erreurs, focus, tableaux et champs restent lisibles.

## 6. Performance et robustesse

- Vérifier les pages sur un appareil mobile modeste et une connexion limitée.
- Mesurer le coût des effets Liquid Glass/WebGL ; désactiver ou simplifier les effets si le contexte ne les supporte pas.
- Vérifier absence d'erreurs console, de requêtes répétitives évitables et de chargement bloquant.
- Contrôler les états de chargement et les erreurs réseau sans laisser l'interface dans un état ambigu.
- Vérifier que les composants essentiels fonctionnent sans animation et sans dépendance visuelle distante.

## 7. Preuves et état

| Domaine | Preuve disponible dans le dépôt/CI | État de recette |
| --- | --- | --- |
| Home responsive et accessibilité | `tests/browser/home.spec.ts` ; CI à confirmer après les derniers correctifs | En attente |
| Auth navigateur | `tests/browser/auth.spec.ts` et job Auth browser | En attente de résultat CI courant |
| Migrations et assertions SQL | `scripts/db-integration/assertions.sql` et scénarios rapprochement bancaire | Tests exécutés dans les runs précédents ; confirmer le run courant |
| TypeScript, lint, tests unitaires et build | Workflow CI | Confirmer le run courant |
| Espaces métier authentifiés | Pas encore de suite E2E complète démontrée pour tous les modules | À tester |
| Impression A4/80 mm/58 mm sur Chromium et pilotes réels | Procédure documentée dans `docs/product/printing-and-receipts.md` | À tester |
| Navigateurs et appareils réels | Pas de preuve de matrice complète jointe | À tester |
| Staging, sauvegarde/restauration et surveillance | Hors preuve de cette PR | À vérifier avant lancement |

## 8. Critère de sortie

Un domaine ne passe à « validé » que lorsque :
- les scénarios nominaux et négatifs sont exécutés ;
- les contrôles d'autorisation sont vérifiés côté serveur ;
- les erreurs et états vides sont vérifiés ;
- les thèmes, tailles d'écran et interactions clavier pertinentes sont testés ;
- les preuves sont attachées à un commit ou à un rapport de recette daté.

Ne pas calculer un pourcentage global à partir du nombre de cases cochées : les domaines ont des niveaux de risque et des poids différents. La mise en production exige en plus une revue de sécurité, une stratégie de sauvegarde/restauration, une surveillance et une validation juridique/fiscale adaptée aux pays ciblés.
