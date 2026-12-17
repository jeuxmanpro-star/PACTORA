# PACTORA — Studio de visualisation et de design documentaire

## Objectif produit

Deux ateliers complémentaires donnent aux organisations la maîtrise de leurs représentations métier :

- **Analyses & graphiques** : choisir une source réelle, une période, un objectif de lecture, une famille de graphique, une palette et un style ; enregistrer les vues utiles à l'équipe.
- **Studio documentaire** : créer des modèles distincts par famille, ajuster les paramètres de page et de composition, ajouter des blocs structurés, prévisualiser, importer/exporter le modèle JSON et définir un modèle par défaut.

Les deux studios sont accessibles depuis la navigation de l'espace d'organisation.

## Analyses et géométrie

Le catalogue distingue les objectifs analytiques avant de proposer les formes :

| Objectif | Formes disponibles |
|---|---|
| Tendance | Courbe, aire, aires empilées, colonnes |
| Comparaison | Barres, colonnes, barres empilées, radar, tableau |
| Composition | Secteurs, anneau, barres empilées, aires empilées, treemap |
| Distribution | Histogramme, carte thermique, nuage de points, tableau |
| Relation | Nuage de points, bulles, carte thermique |
| Flux / étapes | Entonnoir, cascade, barres empilées |
| Performance | KPI, jauge avec objectif, cascade, courbe |
| Détail | Tableau, barres, carte thermique |

Le moteur SVG réutilisable prend en charge vingt familles : `line`, `area`, `stacked_area`, `column`, `stacked_column`, `bar`, `stacked_bar`, `pie`, `donut`, `scatter`, `bubble`, `radar`, `heatmap`, `funnel`, `waterfall`, `treemap`, `histogram`, `gauge`, `kpi` et `table`.

Paramètres actuellement proposés : source, période (3, 6, 12 ou 24 mois), comparaison avec la période précédente ou la même période l'année précédente (quand la fenêtre disponible le permet), export CSV protégé contre les formules de tableur, type, style (clair, éditorial, doux, contrasté, technique), palette (PACTORA, minérale, forêt, terre, monochrome, contraste), grille, légende, valeurs et objectif de jauge. Les courbes proposent trois interpolations (lissée, segments droits, escalier), une droite de tendance linéaire facultative et une animation douce respectant `prefers-reduced-motion`. L'histogramme regroupe les observations en classes de fréquence au lieu de réutiliser un graphique à barres. Les suggestions de formes dépendent de l'objectif analytique et ne sont pas un simple choix décoratif.

### Sources de données actuellement raccordées

- volume mensuel de documents, factures et devis ;
- montants facturés par mois, dans la devise de base de l'organisation ;
- paiements reçus par mois, dans la devise de base de l'organisation ;
- répartition des documents par type ;
- répartition des documents par statut.

La fonction SQL `get_organization_visualization_snapshot` applique l'appartenance à l'organisation, limite la plage à 731 jours et n'additionne jamais des montants de devises différentes. Les vues sauvegardées conservent la source et la configuration, pas une copie des données financières.

Les autres domaines (dépenses, trésorerie, contrats, stocks, activité des équipes) sont des sources d'extension prévues ; ils ne sont pas présentés comme raccordés dans cette première livraison.

## Familles documentaires

Le catalogue couvre seize familles avec des objectifs et des sections propres :

| Famille | Identité fonctionnelle |
|---|---|
| Facture | Lignes, taxes, total, échéance, instructions de paiement |
| Devis | Proposition, périmètre, validité, acceptation |
| Pro forma | Estimation et avertissement de non-facture définitive |
| Avoir | Facture d'origine, motif, montant crédité |
| Reçu | Preuve d'un paiement, mode, référence, ticket thermique |
| Bon de commande | Fournisseur, articles commandés, lieu et date de livraison, approbation |
| Bon de livraison | Quantités livrées/reçues, réserves, signatures |
| Contrat | Parties, type, période, obligations, clauses et signatures |
| Relevé de compte | Période, soldes d'ouverture et de clôture, mouvements |
| Relance | Échéances, sommes dues, options de règlement |
| Justificatif de dépense | Bénéficiaire, motif, lignes et validation |
| Bon de réception | Articles reçus, contrôle qualité, écarts |
| Rapport d'intervention | Lieu, travail effectué, observations et validation |
| Attestation / certificat | Bénéficiaire, déclaration, référence et autorité |
| Courrier | Expéditeur, destinataire, objet, corps et annexes |
| Rapport | Synthèse, méthodologie, KPI, graphiques et recommandations |

Chaque famille possède un style de départ et une structure de sections. Le catalogue de styles propose vingt-quatre directions visuelles ; chaque preset applique une palette, un en-tête, une densité, un style de tableau, l'alignement des totaux, une paire typographique et une échelle de texte. Tous ces paramètres restent modifiables après sélection. Les palettes restent sobres et utilisent la marque comme accent, sans imposer un fond violet ou cyan.

## Personnalisation

Un modèle contient :

- format A4, A5, A3 ou ticket thermique, orientation, marges et fond ;
- styles d'en-tête, densité, tableaux, alignement des totaux ;
- polices, tailles, interligne, six couleurs de thème ;
- visibilité de l'en-tête de marque, de la référence en pied de page, des taxes, du paiement, des zones de signature et de cachet, et du filigrane ;
- position du cachet et disposition des signatures ;
- libellés personnalisés ;
- blocs réordonnables : titre, texte, tableau (lignes séparées, cellules avec `|`), signature, cachet, conditions, séparateur, chronologie, mini-graphique, emplacement image, QR et code-barres ;
- le mini-graphique est rendu depuis des données numériques structurées. Les blocs image, QR et code-barres sont des emplacements visuels : ils ne téléchargent pas encore de média et ne produisent pas de symbole scannable.

Les zones de signature et de cachet sont des emplacements de composition ; le rattachement aux actifs de signature/cachet déjà créés et l'insertion de médias réels restent à intégrer. Les blocs sont des données structurées et du texte borné. Les titres, tableaux, signatures, cachets, conditions, chronologies et mini-graphiques ont un rendu spécialisé partagé entre l'aperçu et l'impression. Un mini-graphique accepte une configuration JSON bornée (`labels` et `values`). Les blocs image, QR et code-barres sont des emplacements de composition : le stockage média et les encodeurs scannables ne sont pas encore raccordés. Le moteur n'exécute ni HTML arbitraire ni JavaScript importé. L'import JSON est limité à 64 Kio et validé par le schéma Zod avant affichage ou sauvegarde.

## Persistance, gouvernance et intégrité

- `organization_document_templates` est tenant-scoped, avec RLS et gestion réservée aux rôles owner/admin/manager.
- Un seul modèle par défaut est autorisé pour une famille documentaire dans une organisation.
- La sauvegarde et le changement de modèle par défaut sont atomiques via RPC.
- Les révisions sont incrémentées à chaque modification ; les changements sont tracés dans `audit_logs`.
- Les vues graphiques sont conservées dans `organization_visualization_views`, avec la même séparation par organisation et gouvernance.
- Les snapshots de modèles sont figés à l'émission d'un document commercial, à l'enregistrement d'un paiement (reçu) et à l'activation d'un contrat. Une modification ultérieure du modèle ne réécrit donc pas le rendu historique.
- Les snapshots ne sont pas fournis par le navigateur : les triggers les affectent depuis le modèle par défaut côté base.

## Rendu actuellement raccordé

Le rendu d'impression utilise le modèle sauvegardé ou le snapshot historique pour :

- factures, devis, pro forma, avoirs, bons de commande et bons de livraison ;
- reçus issus des paiements enregistrés ;
- contrats actifs, avec obligations structurées.

L'impression passe par la boîte de dialogue native du navigateur (imprimer ou enregistrer en PDF). Le studio propose aussi des aperçus de structure pour les autres familles, mais celles-ci doivent encore être raccordées à leurs sources de données métier et à leurs routes d'impression avant d'être considérées comme des documents opérationnels complets.

Les contrats n'exposent pas leurs notes internes dans le rendu imprimable. Les clauses propres à un contrat doivent être placées dans les blocs de modèle prévus à cet effet.

## Contrôles et tests

- Tests unitaires du catalogue de graphiques, des suggestions, de la normalisation des données, des buckets mensuels, des familles documentaires, des compatibilités et des validations de modèle.
- Assertions PostgreSQL pour l'isolation tenant, les rôles, les modèles par défaut, les révisions, l'audit, les vues sauvegardées, les limites de période et l'immutabilité des snapshots de facture, reçu et contrat.
- Les vérifications CI, les migrations Supabase, le build et le smoke test doivent réussir sur le HEAD final avant clôture.


## Principes d'accessibilité issus de la recherche

- Choisir la forme en fonction de la question (tendance, comparaison, composition, distribution), et non seulement de l'apparence.
- Garder peu de séries et de catégories ; les secteurs et anneaux déclenchent un avertissement au-delà de cinq catégories.
- Associer les couleurs à des libellés directs et à une table de données alternative ; ne jamais faire reposer toute l'information sur la couleur.
- Maintenir un contraste suffisant pour les éléments graphiques et les textes.
- Structurer les documents avec une hiérarchie de titres et des tableaux compréhensibles.

Références de conception consultées :
- Office for National Statistics — [Using colours in charts](https://service-manual.ons.gov.uk/data-visualisation/colours/using-colours-in-charts)
- Consumer Financial Protection Bureau — [Data visualization guidelines](https://cfpb.github.io/design-system/guidelines/data-visualization-guidelines)
- U.S. Web Design System — [Data visualizations](https://designsystem.digital.gov/components/data-visualizations/)
- W3C WAI — [WCAG 2.2, non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast)
- GOV.UK — [Publishing accessible documents](https://www.gov.uk/guidance/publishing-accessible-documents)
