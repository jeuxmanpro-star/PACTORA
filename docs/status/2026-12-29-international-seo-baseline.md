# PACTORA — base SEO internationale

Date : 29 décembre 2026  
Branche : `main`

## Bloc livré

- La description publique décrit désormais les fonctions principales (devis, factures, paiements, trésorerie, achats, contrats et documents) sans promesse liée à un pays.
- Les mots-clés et mentions géographiques Burkina Faso / Afrique francophone ont été retirés des métadonnées globales : le produit vise un usage international et les balises de mots-clés ne remplacent pas un contenu réellement pertinent.
- La locale Open Graph régionale `fr_BF` a été retirée tant qu'il n'existe pas de variantes de contenu localisées à déclarer. Le document reste en français (`lang="fr"`).
- Un test de contrat protège cette portée internationale et la présence des métadonnées Open Graph / Twitter.

## Recherche et fondement

- Google indique que les extraits sont principalement générés depuis le contenu visible ; une meta description concise et spécifique peut être utilisée lorsqu'elle décrit mieux la page. Les listes de mots-clés dans la description sont déconseillées : https://developers.google.com/search/docs/appearance/snippet
- Les variantes régionales ou linguistiques doivent être de vraies versions de contenu reliées explicitement (par exemple avec `hreflang`) ; une locale seule ne crée pas une version localisée : https://developers.google.com/search/docs/specialty/international/localized-versions
- Les titres doivent être descriptifs et concis : https://developers.google.com/search/docs/appearance/title-link

## Limites

Ce changement ne rend pas l'application multilingue et ne garantit aucun classement. Les pages publiques prioritaires doivent ensuite recevoir des titres/descriptions propres à leur contenu. Une stratégie `hreflang` ne sera ajoutée qu'après la création de vraies URL de langues/régions alternatives. La propriété Search Console, l'indexation, les backlinks et les performances de recherche restent à contrôler après déploiement.

## Validation

Le test de contrat est ajouté à Vitest. Le résultat de la CI doit être vérifié sur le SHA de ce commit ; aucun succès n'est présumé ici.
