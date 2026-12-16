# PACTORA — Design system

## Visual principle

PACTORA is a restrained professional SaaS interface, not a violet/blue themed product.

- Light theme: white and very light neutral surfaces, dark readable text.
- Dark theme: charcoal/near-black surfaces, light readable text.
- The current in-repo mark uses a lilac → violet → deep-night gradient. Treat those sampled values as provisional brand accents, not as page background colours. The SVG is an implementation approximation, not an approved master logo.
- Avoid full-screen violet/blue gradients, saturated decorative backgrounds and generic AI-dashboard styling.

## Brand accents

| Token | Value | Intended use |
| --- | --- | --- |
| Brand lilac | `#B45BDB` | Dark-theme active controls and soft brand highlights, sampled from the current SVG mark |\n| Brand violet | `#5539C8` | Light-theme primary action, active navigation and selected states, sampled from the current SVG mark |\n| Brand night | `#15213F` | Deep logo tone for restrained contrast, never a page-wide accent |\n| Brand star | `#6C4AD0` | Small identity detail from the current SVG mark |
| Secondary series | Use a data-specific accessible colour | Charts must encode data meaning, not add decorative brand gradients |
| Dark surface | `#17191D` | Dark theme page surface |
| Dark panel | `#20232A` | Dark theme cards and work surfaces |
| Light surface | `#FAFAFB` | Light theme page surface |
| Light panel | `#FFFFFF` | Light theme cards and work surfaces |

Semantic states (success, warning, destructive) retain their own meaning and must not be replaced by brand violet.

## Neutral surface tokens\n\n| Token | Light | Dark |\n| --- | --- | --- |\n| Canvas | `#FAFAFB` | `#17191D` |\n| Panel | `#FFFFFF` | `#20232A` |\n| Primary text | `#17191D` | `#F4F5F7` |\n| Muted text | `#737982` | `#A8ADB7` |\n| Divider | `#E8E9EC` | `#363B45` |\n\nThe values are implemented as workspace-scoped CSS custom properties. They keep financial tables, document previews and long-form content opaque.\n\n## Where effects belong

- Liquid Glass belongs on controls and transient surfaces: action buttons, tabs, popovers, menus, dialogs and confirmations.
- Tables, forms, document previews, financial figures and long-reading surfaces must remain sufficiently opaque.
- Glass must not make the whole dashboard violet, blue or translucent.
- Use refraction and motion selectively; never at the cost of legibility or input precision.
- Respect `prefers-reduced-motion`, keyboard navigation and mobile performance.

## Liquid Glass integration

Upstream: https://github.com/bilalgursen/liquid-glass  
Documentation: https://liquidglass.onemorethink.dev/docs  
Pinned upstream commit: `ce60ac1563d41a28db965233eeb793e6608b7774`  
License notice: `THIRD_PARTY_NOTICES/liquid-glass-MIT.txt`

The current pilot vendors the exact dependency closure of `GlassActionButton` under `src/components/liquid-glass/`. Do not edit those upstream files. To update them, review a new upstream commit, recalculate the dependency closure, copy the files verbatim and update the pinned SHA and MIT notice.

Tailwind CSS v4 is configured for the component utilities without importing Tailwind Preflight. This avoids a global reset over the existing application CSS.

## Motion and interaction policy\n\n- Use the upstream `GlassActionButton` for meaningful asynchronous actions where pending and success states are real.\n- Use `sweepPage` only for rare, deliberate transitions after a completed action or route change; it is not a page-load animation.\n- The in-repository `glass-sweep.ts` documents the transition timing and fallback. Keep upstream renderer/model files verbatim and customize through the documented options.\n- Never animate continuously when the interface is idle. Honour reduced-motion and reduced-transparency preferences, and provide a non-WebGL/non-backdrop-filter fallback.\n- Do not apply glass to tables, document bodies, money values, text fields that require precision, or dense operational lists.\n\n## Current adoption

- Liquid Glass action button: contact creation, contact update/archive and sales document creation.
- A short violet/blue success burst is added by PACTORA CSS around the component's success state; the upstream component itself remains untouched.
- Other Liquid Glass controls are not yet installed into application screens. Integrate them one workflow at a time after CI and browser verification.
- The WebGL2 engine is present through the upstream component dependency closure; browser rendering, WebGL fallback and mobile performance still require real browser QA.

## Direction glass : accueil et enveloppe de travail

La page publique et la navigation de l'espace de travail utilisent des bases neutres, des accents inspirés du monogramme violet/bleu et des surfaces flottantes translucides. Les cartes de contenu et surfaces de données restent opaques. La maquette dans l'accueil est explicitement marquée comme illustrative et ne représente pas de vraies données ; les signatures et automatisations sont identifiées comme futures.

Le sélecteur de thème réutilise `GlassLayer` du pilote WebGL déjà présent ; le verre de l'enveloppe et des cartes flottantes de l'accueil est du CSS `backdrop-filter`, pas une réfraction WebGL. Les préférences de réduction de mouvement/transparence, le contraste renforcé, les couleurs forcées et l'absence de support du filtre disposent de replis. La préférence de thème reste utilisable pour la page courante si le stockage local est refusé.

Ces règles ne valent pas preuve de conformité WCAG : une validation visuelle et de contraste sur les deux thèmes, au clavier et sur appareils mobiles, ainsi qu'un profilage WebGL et des effets pendant le défilement restent nécessaires. Les espaces authentifiés nécessitent Supabase et n'ont pas été vérifiés de bout en bout par cette modification.

## Authentification et invitation

La connexion, l'inscription et l'acceptation d'invitation partagent une enveloppe claire/sombre responsive : éléments de marque et carte de verre CSS sur le côté, texte et champs sur une surface opaque. Le bouton de thème reprend le pilote WebGL déjà utilisé ; l'interface reste utilisable sans cet effet. Les formulaires disposent d'états de chargement, de retour serveur et d'un contrôle accessible pour afficher/masquer le mot de passe. Les erreurs réseau du fournisseur affichent un message générique et récupérable.

Les polices DM Sans et Manrope sont distribuées localement via Fontsource (fichiers et licences OFL dans leurs paquets npm), sans requête Google Fonts du navigateur. Les tests Playwright exercent navigation, thème, affichage du mot de passe, erreur sans configuration et pages publiques, sur Chromium desktop et émulation mobile. Axe est exécuté sur ces trois écrans en clair et sombre. Ces vérifications automatiques ne constituent ni une certification WCAG ni un test de tous les navigateurs, ni une connexion à un Supabase réel.
