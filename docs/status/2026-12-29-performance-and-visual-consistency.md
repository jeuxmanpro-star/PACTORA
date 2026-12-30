# PACTORA — performance et cohérence visuelle (29 décembre 2026)

## Travail intégré sur `main`

- Les surfaces sombres du shell et des états de chargement sont alignées sur le graphite (`#17191d` / `#202328`) ; le violet et le bleu restent des accents, pas des fonds dominants.
- Les états de chargement des modules restent spécifiques à leur contexte, avec une animation de progression et un fallback respectant `prefers-reduced-motion`.
- Les modules coûteux restent chargés à la demande : OCR/Tesseract, parsing PDF, génération DOCX, visualiseur PDF, éditeur d'image et modèle de suppression d'arrière-plan.
- Un test de contrat protège désormais ces frontières de chargement différé contre les imports statiques accidentels.
- Le pipeline CI a été regroupé en un seul job : une installation npm, puis audit des dépendances, migrations PostgreSQL, TypeScript, ESLint, tests unitaires, build, tests Supabase et tests navigateur. Le cache npm utilise le manifeste `package.json` puisque le dépôt ne contient pas de lockfile.

## Références techniques

- Next.js recommande de conserver les composants serveur par défaut, de charger les composants clients et bibliothèques tiers uniquement lorsque nécessaire, et d'utiliser le streaming / `loading.tsx` pour éviter les waterfalls de navigation.
- Les bibliothèques graphiques doivent exposer les données sous une forme accessible ; les graphiques avancés PACTORA incluent un tableau de données sémantique en complément de leur rendu visuel.

## Validation

- Le commit qui regroupe la CI doit encore terminer son workflow GitHub Actions.
- Le test de chargement différé vient d'être ajouté et sera exécuté dans ce workflow.
- Le déploiement Vercel de production reste bloqué par le contrat d'environnement : clé Supabase de service absente, URL applicative de production non vérifiée et projet Supabase de développement encore configuré.
- Aucun secret n'est ajouté au dépôt et aucun environnement de production n'est créé à partir du projet de développement.
