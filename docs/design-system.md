# PACTORA — Design system

## Visual principle

PACTORA is a restrained professional SaaS interface, not a violet/blue themed product.

- Light theme: white and very light neutral surfaces, dark readable text.
- Dark theme: charcoal/near-black surfaces, light readable text.
- The violet/blue logo palette is an accent system, not a page background system.
- Avoid full-screen violet/blue gradients, saturated decorative backgrounds and generic AI-dashboard styling.

## Brand accents

| Token | Value | Intended use |
| --- | --- | --- |
| Brand violet | `#6848D8` | Primary action, active navigation, focus and selected states |
| Brand blue | `#2868D8` | Secondary chart series and restrained gradients |
| Dark surface | `#17191D` | Dark theme page surface |
| Dark panel | `#20232A` | Dark theme cards and work surfaces |
| Light surface | `#FAFAFB` | Light theme page surface |
| Light panel | `#FFFFFF` | Light theme cards and work surfaces |

Semantic states (success, warning, destructive) retain their own meaning and must not be replaced by brand violet.

## Where effects belong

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

## Current adoption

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

## Native workspace controls — 2026-12-30

The authenticated workspace sets the browser `color-scheme` to match the active theme. Native select menus, date/time controls and other browser-rendered form surfaces therefore use the correct light or dark palette. Checkboxes and radio buttons use the workspace accent, expose a visible keyboard focus ring, and retain a disabled state. This is additive to the shared interaction layer; module-specific form layouts and business behavior are unchanged.

Automated stylesheet contract coverage checks both theme declarations and checkbox/radio focus treatment. Real-browser verification across Chromium, Firefox, Safari and mobile system pickers remains part of the release QA; a stylesheet contract test is not a substitute for that visual check.

## Workspace navigation feedback — 2026-12-30

The organization sidebar uses Next.js App Router `useLinkStatus` to provide per-link pending feedback when a route transition is waiting. The indicator reserves its width in every link, appears only after a short delay to avoid flashing on fast transitions, and stops rotating when reduced motion is requested. It does not disable Next.js Link prefetching, so instant prefetched navigation remains instant and may skip the pending state entirely.

The indicator is decorative; a visually hidden polite status announces that navigation is loading. Automated source/style contract tests cover hook placement, retained prefetching, reserved space, reduced-motion behavior and forced-colors styling. Real-browser and assistive-technology verification remain part of release QA.
