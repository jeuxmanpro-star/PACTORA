# PACTORA — audit des tokens CSS et plan de consolidation

Date de l'audit : 2026-12-16
Branche : `feature/reactbits-visual-system-v1`

## Périmètre vérifié

Fichiers relus sur la branche :
- `src/app/globals.css`
- `src/app/pactora-glass.css`
- `src/app/layout.tsx`
- `src/app/app/workspace-shell.tsx`
- `src/app/app/[organizationId]/documents/print-button.tsx`
- `docs/product/printing-and-receipts.md`

Ordre d'import confirmé dans `src/app/layout.tsx` :
1. `./globals.css`
2. `./pactora-glass.css`

Cet ordre est important : une règle plus tardive de `pactora-glass.css` peut écraser une règle de `globals.css` à spécificité égale.

## Constats vérifiés

### 1. Identité globale contradictoire

`globals.css` contient plusieurs blocs `:root` successifs :
- palette rouge / papier clair historique ;
- palette minérale avec brun et sauge ;
- palette neutre avec accents violet et bleu.

Les variables génériques `--ink`, `--muted`, `--line`, `--paper`, `--red`, `--red-dark` et `--soft-red` sont redéfinies plusieurs fois. Le nom `--red` sert donc de variable de couleur d'action alors que sa valeur évolue jusqu'à devenir un gris foncé.

### 2. Tokens de l'espace de travail dupliqués

Les variables `--workspace-bg`, `--workspace-panel`, `--workspace-ink`, `--workspace-muted`, `--workspace-line` et `--workspace-accent` sont redéclarées dans plusieurs blocs de `globals.css` et `pactora-glass.css`.

Dans `pactora-glass.css`, le bloc final `.workspace-frame` redéfinit notamment les valeurs précédemment posées pour le shell. Les règles de thème sombre sont également réparties entre les deux feuilles. Il faut donc raisonner sur la cascade complète, pas sur un fichier isolé.

### 3. Variables de marque présentes mais pas encore maîtresses

`pactora-glass.css` définit un groupe `--pactora-*` pour la marque et les surfaces claire/sombre. Ce groupe constitue un meilleur point de départ pour une source de vérité, mais ses valeurs doivent être validées avec le logo réellement retenu et les écrans existants avant toute migration.

### 4. Liquid Glass déjà contextualisé

Le shell utilise des surfaces translucides pour la navigation et la barre globale, tandis que les sections de travail, formulaires et cartes de données ont des fonds opaques. Cette séparation doit être conservée : pas de verre transparent derrière les montants, les tableaux ou les documents.

### 5. Le CSS global mélange plusieurs responsabilités

`globals.css` est très volumineux et contient des styles de landing, authentification, espace de travail, modules, impression et variantes historiques. `pactora-glass.css` contient à la fois le shell, les écrans publics, les composants métier et des surcharges successives.

Une extraction vers des fichiers thématiques peut être utile, mais seulement après cartographie des sélecteurs et vérification de l'ordre de cascade.

## Décisions de migration

1. Ne pas supprimer les blocs `:root` ou les anciennes règles à l'aveugle.
2. Introduire une nomenclature sémantique stable : couleur de marque, accent interactif, fond, surface, texte, texte secondaire, bordure, état positif, avertissement et erreur.
3. Garder les alias historiques pendant la migration afin de ne pas casser les composants qui consomment encore `--red`, `--paper` ou `--workspace-*`.
4. Faire migrer un domaine à la fois : shell, authentification, facturation/documents, trésorerie, contrats, puis pages publiques.
5. Vérifier les deux thèmes, les tailles mobiles, les contrastes, les états focus et les sorties imprimées après chaque lot.
6. Retirer les alias et règles mortes uniquement après recherche de leurs usages dans le dépôt.

## Prochaine séquence technique

- [ ] Inventorier toutes les variables CSS et leurs consommateurs.
- [ ] Définir le contrat canonique des tokens PACTORA.
- [ ] Centraliser les valeurs light/dark dans un seul endroit maîtrisé.
- [ ] Migrer le shell sans toucher aux permissions ni aux routes.
- [ ] Migrer les modules un par un.
- [ ] Supprimer les doublons devenus réellement inutilisés.
- [ ] Exécuter build, lint, typecheck, tests et revue navigateur.

## Limites de cet audit

Cet audit est une lecture statique des fichiers de la branche. Aucun build, lint, typecheck, test automatisé ou test navigateur n'a été exécuté ici. Les variables sont repérées dans les feuilles CSS ; la couverture exhaustive de leurs consommateurs dans les composants React reste à terminer.

## Inventaire mesuré — 16 décembre 2026

Scan statique réalisé sur la branche après la première consolidation :

| Feuille | Lignes | Déclarations de variables | Variables distinctes | Blocs `:root` | `!important` |
| --- | ---: | ---: | ---: | ---: | ---: |
| `src/app/globals.css` | 2 399 avant consolidation | 67 | 30 | 3 avant, 1 après | 226 |
| `src/app/pactora-glass.css` | 3 194 | 164 | 71 | 1 | 22 |

Le comptage inclut les propriétés personnalisées locales aux composants et sélecteurs, pas uniquement les tokens globaux. Il s'agit d'un inventaire syntaxique, pas d'une preuve que chaque déclaration est encore consommée.

### Consolidation sûre effectuée

- Les trois blocs `:root` historiques de `globals.css` ont été fusionnés en un seul bloc.
- Pour chaque propriété répétée, la valeur finale effective de la cascade a été conservée.
- Les propriétés uniques des anciens blocs (`--sage`, `--glass-*`, `--brand-*`) ont été préservées.
- Aucun sélecteur métier, calcul, composant React, permission ou requête Supabase n'a été modifié par cette consolidation.
- Les alias historiques restent disponibles ; aucune suppression de variable n'a été tentée.

### Doublons qui restent à traiter

Le scan retrouve notamment quatre déclarations de chacun de ces tokens dans `globals.css` : `--workspace-bg`, `--workspace-panel`, `--workspace-ink`, `--workspace-muted`, `--workspace-line` et `--workspace-accent`. Plusieurs valeurs sont différentes selon les sélecteurs et les thèmes.

Dans `pactora-glass.css`, les mêmes six tokens apparaissent six fois chacun. Les familles `--auth-*`, `--doc-*`, `--home-*` et `--ops-*` ont également plusieurs définitions contextuelles. Elles ne doivent pas être fusionnées mécaniquement : certaines sont des variantes clair/sombre ou des surfaces de domaines distincts.

### Suite obligatoire avant de déclarer la couche CSS terminée

1. Cartographier les déclarations et les consommateurs par sélecteur et par thème.
2. Distinguer les vrais tokens globaux des variables locales de composants.
3. Introduire les tokens sémantiques canoniques sans casser les alias historiques.
4. Migrer séparément le shell, l'authentification, les documents, la trésorerie et les pages publiques.
5. Vérifier les rendus clair/sombre, focus clavier, contrastes, responsive, reduced-motion, reduced-transparency et impression.
6. Ne supprimer les alias et règles mortes qu'après recherche exhaustive des consommateurs et validation CI.

**Limite :** cette étape réduit les blocs racine contradictoires, mais ne constitue pas encore la consolidation complète des tokens ni une validation visuelle à 100 %.

## Consolidation du shell — 16 décembre 2026

La cartographie des déclarations par sélecteur a confirmé que six tokens du shell étaient redéfinis dans plusieurs générations de styles. Les définitions concurrentes ont été retirées en conservant une seule paire claire/sombre dans la couche design system V1.

| Token | Clair canonique | Sombre canonique |
| --- | --- | --- |
| `--workspace-bg` | `#f5f6fa` | `#11141d` |
| `--workspace-panel` | `#ffffff` | `#1b2030` |
| `--workspace-ink` | `#202438` | `#f0f2fa` |
| `--workspace-muted` | `#737b8d` | `#a6afc2` |
| `--workspace-line` | `#e4e7ef` | `#30394d` |
| `--workspace-accent` | `#6651c9` | `#b8a9ff` |
| `--workspace-accent-soft` | `#f0edff` | `#2c2945` |

### Résultat vérifié par scan après migration

- `globals.css` : une paire de valeurs de repli par thème pour les six tokens historiques ; aucun bloc vide.
- `pactora-glass.css` : une paire canonique par thème pour les six tokens du shell, plus une paire pour `--workspace-accent-soft`.
- Les anciennes déclarations concurrentes ont été supprimées : 12 dans `globals.css` et 26 dans `pactora-glass.css`.
- Les dimensions, règles de navigation, surfaces, formulaires et styles de contenu n'ont pas été retouchés par cette migration.
- Les valeurs actives du shell restent celles de la dernière couche V1 ; l'objectif est de rendre cette source de vérité explicite et maintenable, pas de changer la palette.

La validation de non-régression doit confirmer les deux thèmes sur les modules, car un scan CSS ne remplace pas le rendu navigateur.

