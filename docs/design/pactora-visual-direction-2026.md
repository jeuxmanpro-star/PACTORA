# PACTORA — direction artistique et sélection UI (2026)

## Intention

PACTORA doit être immédiatement reconnaissable sans devenir une démonstration d'effets. La direction retenue est éditoriale, institutionnelle et tactile : une base calme, des accents profonds, des surfaces de travail nettes, et du Liquid Glass réservé aux moments où la profondeur améliore réellement la compréhension.

Le produit ne doit pas reprendre un kit SaaS complet ni empiler des animations. Chaque composant doit avoir une fonction, une place et une intensité définies.

## Principes de composition

1. **Hiérarchie avant décoration** — titres, chiffres, statuts, actions et contenu métier doivent être lisibles avant les effets.
2. **Verre contextuel** — navigation, indicateurs synthétiques et surfaces de mise en avant peuvent recevoir le verre réfractif. Les tableaux, formulaires et documents restent majoritairement opaques.
3. **Une signature par écran** — un seul élément visuel dominant par page ; les autres éléments restent en soutien.
4. **Mouvement utile** — les animations signalent un changement, une transition ou une action. Pas de boucle décorative derrière chaque carte.
5. **Données réelles uniquement** — aucun faux montant, faux graphique ou reçu fictif dans un espace client.
6. **Accessibilité et robustesse** — focus visible, clavier, contraste, responsive, prefers-reduced-motion, prefers-reduced-transparency et solution de repli si WebGL n'est pas disponible.

## Bibliothèques à explorer

| Source | Usage pertinent dans PACTORA | Décision |
| --- | --- | --- |
| [React Bits](https://reactbits.dev/) / [React Bits Pro](https://pro.reactbits.dev/docs/components) | Effets ciblés : Glass Coins, Receipt Printer, Particle Chart, Synaptic Shift | Garder la sélection, installer les sources Pro avec la licence du projet avant intégration. |
| [21st.dev](https://21st.dev/community/components) | Découverte de composants isolés, dashboards, shaders, boutons et navigation | Référence d'exploration ; examiner auteur, code, dépendances et licence de chaque composant. |
| [Magic UI](https://magicui.design/docs) | Présentation, transitions et éléments de marketing | Réserver principalement au site public et à quelques transitions. |
| [Motion Primitives](https://motion-primitives.com/) | Micro-interactions d'interface et transitions de contenu | Candidat privilégié pour les interactions sobres dans l'application. |
| [Cult UI](https://cult-ui.com/) | Contrôles tactiles, surfaces et composants avec personnalité | À évaluer composant par composant. |
| [Kibo UI](https://www.kibo-ui.com/) | Composants spécialisés qui complètent shadcn | À évaluer selon les besoins réels, sans installer tout le catalogue. |
| [Aceternity UI](https://ui.aceternity.com/) | Effets de mise en scène très visibles | Usage rare, surtout marketing ; éviter les effets cinématiques dans les tâches quotidiennes. |
| [Paper Shaders](https://shaders.paper.design/) | Matières WebGL et fonds shader légers | Candidat pour un accent visuel unique ; respecter Apache-2.0 et conserver LICENSE/NOTICE lors d'une redistribution du code. |
| [shadcn directory](https://ui.shadcn.com/docs/directory) | Découverte de registres compatibles | Point d'entrée pour trouver des composants spécialisés, pas une direction artistique en soi. |

### Références vérifiées

- 21st.dev présente un catalogue communautaire de composants React/Next.js avec démonstrations et attribution aux auteurs : https://21st.dev/community/components
- Le dépôt Paper Shaders décrit des shaders Canvas/WebGL personnalisables et annonce une licence Apache 2.0 pour les usages commerciaux dans les produits finis : https://github.com/paper-design/shaders
- Les comparatifs 2026 distinguent utilement les kits de landing pages (Magic UI, Aceternity) des briques d'interaction produit (Motion Primitives, Animate UI) : https://www.subframe.com/tips/best-animated-react-component-libraries

## Règles d'intégration des quatre composants React Bits Pro

### Glass Coins — Trésorerie
- Accent visuel dans une zone de synthèse, jamais derrière les soldes ou les lignes de mouvements.
- Ne jamais associer une animation à un montant qui ne vient pas des comptes réellement chargés.
- Désactiver ou réduire le mouvement si l'utilisateur le demande ou si le système le préfère.

### Receipt Printer — documents commerciaux
- Candidat pour l'aperçu vivant d'une facture ou d'un reçu, pas comme remplacement de la facture officielle.
- Alimenter exclusivement depuis le document sélectionné et ses lignes persistées.
- Garder les calculs de sous-total, taxe, total, paiements et remboursements côté métier existant.
- L'impression PDF finale doit rester stable, paginée et exploitable même sans animation.

### Particle Chart — analyses
- Connecter uniquement à une série métier existante et clairement datée.
- Afficher période, devise, unité et définition de l'indicateur.
- Prévoir une présentation statique accessible et ne jamais utiliser les valeurs d'exemple du composant en production.

### Synaptic Shift — surfaces de mise en scène
- Un seul emplacement éventuel sur l'accueil de l'espace de travail.
- Intensité et opacité basses ; jamais sous un tableau, un formulaire ou une donnée dense.
- Couper automatiquement l'animation en reduced-motion et sur les appareils à ressources limitées si nécessaire.

## État du dépôt et suite

- La base Liquid Glass existe déjà dans `src/components/liquid-glass` et est utilisée dans plusieurs espaces.
- Facturation : `src/app/app/[organizationId]/billing`.
- Détail et impression des documents : `src/app/app/[organizationId]/documents/[documentId]` et `print-button.tsx`.
- Trésorerie : `src/app/app/[organizationId]/cash`.
- Le détail de document a reçu une première passe de présentation éditoriale et de mise en page A4 dans `src/app/globals.css`.
- Les composants React Bits Pro ne sont pas encore installés : l'installation exige la clé de licence du titulaire, conservée uniquement dans un fichier local non commité. Ne jamais inventer ni commiter cette clé.

## Contrôle qualité avant fusion

- [ ] Vérifier le code source et la licence de chaque composant installé.
- [ ] Confirmer que les props utilisées correspondent à la version installée.
- [ ] Connecter les composants aux données réelles et aux permissions existantes.
- [ ] Tester clavier, focus, contraste, mobile, mode sombre et reduced-motion.
- [ ] Tester l'impression A4 et l'export PDF sur plusieurs navigateurs.
- [ ] Exécuter `npm run typecheck`, `npm run lint`, `npm test` et `npm run build`.
