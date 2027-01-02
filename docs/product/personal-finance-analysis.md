# Finances personnelles — analyse des achats

## Parcours
Dans **Mes finances**, choisir une devise puis un mois, ou **Toutes les périodes**. Les revenus, dépenses, différence, répartition par catégorie, journal et export CSV utilisent exactement la même sélection. Les limites des mois sont inclusives ; aucune conversion ou addition de devises différentes n'est effectuée.

Les catégories de dépenses sont regroupées selon leur libellé, triées par montant décroissant, et accompagnées du nombre d'opérations et de leur part des dépenses. Les parts sont tronquées à deux décimales : leur somme peut être légèrement inférieure à 100 %. Le graphique historique reste explicitement une tendance sur les six derniers mois, indépendamment du mois analysé.

Les montants sont calculés en unités mineures avec des entiers exacts. Création et modification refusent les décimales excessives au lieu de les arrondir : FCFA sans décimales, EUR/USD jusqu'à deux. Les montants positifs sont limités à la borne existante du serveur, 1 000 000 000 000 000 unités mineures.

Un changement de devise en échec conserve la sélection et les données précédentes et affiche une erreur. Les changements concurrents de devise sont bloqués pendant le chargement. Le bouton d'export est indisponible pendant ce chargement ou quand la sélection ne contient aucune opération.

## Export
CSV UTF-8 avec BOM, séparateur point-virgule, montants mineurs exacts, en-têtes et nom de fichier contenant la devise et la période. Les cellules sont échappées et les formules potentielles neutralisées par une apostrophe, y compris après espaces. Le fichier est généré localement sans envoi à un service externe ; l'URL temporaire est libérée après un délai pour permettre le téléchargement.

## Portée et limites
La lecture et les écritures réutilisent les routes personnelles authentifiées existantes et leur filtre propriétaire. Aucune table, politique, permission ou donnée distante n'est modifiée par cette tranche. Les lectures actuelles sont plafonnées à 1 000 opérations ; un avertissement est affiché quand le plafond est atteint. Les totaux et exports décrivent les opérations chargées et ne doivent pas être assimilés à un relevé bancaire exhaustif. Le journal affiche au plus 250 lignes mais l'export contient toute la sélection chargée.

Il ne s'agit pas d'un module d'objectifs d'épargne, d'un rapprochement bancaire ni d'un budget prévisionnel. Ces fonctions restent hors de cette tranche.
