# Import intelligent d’un justificatif PDF dans une dépense

## Parcours
Depuis **Dépenses**, le formulaire accepte le justificatif PDF original (6 Mo maximum). Le document peut contenir jusqu’à 50 pages. L’utilisateur choisit **une page**, puis lance **Analyser cette page**. L’analyse ne concatène jamais plusieurs reçus en une seule dépense.

La lecture exploite d’abord le texte intégré au PDF. Si la page ne contient pas assez de texte utile, elle est rendue dans un canevas limité à 2400 pixels sur son plus grand côté, puis reconnue avec le moteur OCR existant français/anglais. Les ressources PDF, canevas et OCR sont libérées après réussite ou échec. Aucun nouveau service externe n’est utilisé.

Les suggestions montrent commerçant, date, référence, total et texte source. Le texte natif n’est pas présenté comme un résultat OCR et n’a pas de score OCR inventé. Aucun champ du formulaire n’est modifié par l’analyse seule. **Utiliser les suggestions de cette page** est une action explicite ; le bouton ne peut être appliqué deux fois pour la même analyse. Changer de page efface les suggestions, sans effacer les champs déjà saisis.

Le montant ne peut être repris que si la devise est explicitement reconnue et correspond à celle de l’organisation. Les contrôles existants de confiance des champs et de cohérence HT/TVA/TTC restent actifs. Le seuil global OCR s’applique toujours aux pages scannées et aux photos. Un texte natif ne prouve pas l’authenticité du justificatif : la confirmation humaine reste obligatoire. Les valeurs non fiables laissent les lignes à saisir manuellement.

L’enregistrement reste effectué par l’action de création de dépense existante, avec sa validation, ses autorisations et son archivage privé du fichier original complet. La page choisie est indiquée dans les notes ; le PDF n’est pas modifié. La création de plusieurs dépenses depuis un PDF de plusieurs reçus reste une opération manuelle, une dépense à la fois.

## Échecs et limites
- PDF protégé : demander une copie déverrouillée, sans tenter de contourner le mot de passe.
- Fichier falsifié, trop volumineux, PDF invalide ou trop de pages : message explicite ; aucune suggestion partielle n’est publiée.
- Page sans texte reconnu : choisir une autre page ou saisir les informations manuellement.
- Réseau indisponible lors du chargement du moteur OCR : afficher l’erreur et permettre la saisie manuelle.
- Les tableaux sur plusieurs pages et les factures dont le total se trouve sur une autre page ne sont pas agrégés automatiquement.

## Vérifications
Les tests unitaires couvrent texte natif, isolation de page, formats et limites, montant/devise/cohérence, scans, mot de passe, erreurs et nettoyage des ressources. La vérification navigateur utilise une page d’essai du formulaire réel sans session ; elle ne constitue pas un essai de persistance sur un compte connecté.

### Résultats de validation de cette tranche
- 1 196 tests unitaires du dépôt réussis, dont 15 nouveaux tests de l’import PDF.
- Contrôle de types réussi ; ESLint sans erreur (avertissements préexistants).
- Navigateur : deux pages natives avec totaux différents, reprise explicite, absence de double application, notes avec numéro de page, devise étrangère et totaux incohérents, PDF protégé/falsifié, véritable PDF scanné reconnu par OCR, et écran 390 pixels sans débordement.
- L’enregistrement avec un compte connecté, l’archivage réel du justificatif et l’isolation multi-tenant n’ont pas été réexercés ; aucun code de persistance, migration ou politique d’accès n’a été changé.
- Ajustements annexes : compatibilité du type d’environnement administrateur avec Node.js et correction de trois assertions obsolètes (message « server-only » et locale passée au composant différé). Aucun comportement métier de ces modules n’a été changé.
