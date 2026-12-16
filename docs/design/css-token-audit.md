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
