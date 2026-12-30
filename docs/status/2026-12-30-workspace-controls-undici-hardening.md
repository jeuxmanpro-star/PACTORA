# PACTORA — finition des contrôles natifs et durcissement Undici

Date : 30 décembre 2026  
Branche : `main`

## Livré sur main

- Le style commun du workspace n'applique plus les dimensions, bordures et fonds de champs texte aux contrôles natifs spécialisés : `file`, `range`, `color`, `button`, `submit`, `reset` et `image`.
- Les états de focus, désactivé et les règles mobiles utilisent la même exclusion afin de ne pas dégrader les sélecteurs de fichiers, curseurs, palettes de couleur ou boutons natifs.
- Le workspace déclare `color-scheme: light` et passe à `dark` lorsque le thème sombre est actif ; cases à cocher et boutons radio gardent leur accent et leur focus clavier.
- Undici direct passe de `^6.21.3` à `^6.29.2`.

## Recherche technique

- MDN documente que `color-scheme` adapte notamment les contrôles de formulaire et barres de défilement natifs : https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/color-scheme
- WCAG 2.2 SC 2.5.8 fixe une taille minimale de cible de 24 × 24 CSS px, sous réserve des exceptions prévues : https://www.w3.org/TR/WCAG22/#target-size-minimum
- Les notes de version officielles d'Undici 6.29.2 recensent quatre correctifs de sécurité, dont CVE-2026-141996 et CVE-2026-141997 : https://github.com/nodejs/undici/releases

## Commits concernés

- `9e73e6015c1fa4b816688de9e774661421877541` — mise à niveau Undici.
- `653b3b1e3dfdfd46455a084c0684cdee126462f8` — thème des contrôles natifs.
- `4a7824a933a837b13d5befc98fe676778b8a882f` — tests du thème et du focus.
- `51d597d3e34ac7111f3326b192b766c1410a6915` — préservation des contrôles natifs spécialisés.
- `68cb9030f2265c37dd750b26f629f7eee3f5f441` — test de non-régression.

## Validation et limites

- Le test de contrat CSS couvre les exclusions des contrôles spécialisés et les déclarations de thème.
- Le workflow GitHub Actions du HEAD observé (`68cb9030f2265c37dd750b26f629f7eee3f5f441`) est encore en attente ; aucun job n'est remonté au moment du relevé.
- Le statut Vercel du commit est en échec sur la limite de création/build de déploiements. Aucun nouveau preview n'est disponible et aucun déploiement manuel n'a été déclenché.
- Aucun test local, build complet ni audit de dépendances de l'ensemble du graphe n'a été exécuté dans cette phase.
- La mise à niveau d'Undici réduit le risque lié à cette dépendance, mais ne constitue pas un audit de sécurité global ni une preuve que la version installée en production a déjà changé.

## Suite nécessaire

1. Obtenir un run CI complet sur le HEAD courant.
2. Confirmer la version Undici résolue dans l'installation et le runtime après un build validé.
3. Vérifier visuellement les contrôles spécialisés en clair/sombre sur Chromium, Firefox, Safari et mobile.
4. Reprendre l'audit de release sur les parcours métier, rôles, isolation organisationnelle, secrets de production et tests de bout en bout.
