# Link Preview — protocole de validation publique

## Objet

Ce protocole complète les tests automatisés du Link Preview System. Il sert à vérifier le comportement réel des métadonnées sociales et de la bannière PACTORA depuis des crawlers externes, sans confondre une CI réussie avec une validation sur Internet.

## Conditions préalables obligatoires

- La PR qui contient le système et ses dépendances est intégrée dans une version candidate autorisée.
- Une URL de production publique en HTTPS est disponible.
- La variable d'origine publique de métadonnées pointe vers cette URL canonique.
- La page d'accueil est accessible anonymement, sans cookie, session ni redirection vers une page de connexion.
- Le fichier `/brand/pactora-social-preview.webp` est accessible anonymement.
- Aucun secret, jeton, identifiant privé ou URL de prévisualisation non publique n'est placé dans les métadonnées.
- Le déploiement et toute migration éventuelle ont reçu une autorisation explicite.

Ne pas lancer ce protocole sur un environnement de production sans autorisation explicite. Ne jamais exposer une URL privée, un jeton ou une donnée d'organisation dans les captures de preuve.

## Contrôle HTTP de base

Depuis un environnement autorisé, vérifier la page publique et l'image :

```sh
curl -sS -D /tmp/pactora-page-headers.txt -o /tmp/pactora-page.html https://PACTORA_PUBLIC_HOST/
curl -sS -D /tmp/pactora-image-headers.txt -o /tmp/pactora-social-preview.webp https://PACTORA_PUBLIC_HOST/brand/pactora-social-preview.webp
```

Résultats attendus :

- La page retourne HTTP 200 sans authentification.
- La page n'est pas redirigée vers /login.
- La réponse de l'image retourne HTTP 200.
- Le type MIME de l'image est `image/webp`.
- L'image est bien la bannière approuvée PACTORA, au format 1200 × 630.
- Le fichier est servi sans cookie ni en-tête d'autorisation.

## Vérification du HTML initial

Inspecter le HTML reçu directement du serveur, sans exécuter JavaScript. Les métadonnées doivent être présentes dans le document initial.

Vérifier au minimum :

- `og:title`
- `og:description`
- `og:type`
- `og:url`
- `og:image`
- `og:image:width` = `1200`
- `og:image:height` = `630`
- `og:image:type` = `image/webp`
- `og:image:alt`
- `twitter:card` = `summary_large_image`
- `twitter:image`
- `twitter:image:alt`

Les URL canoniques et images doivent être absolues, en HTTPS, et appartenir au domaine public officiel. Aucune URL localhost, IP privée, domaine de preview ou placeholder ne doit apparaître.

## Contrôle des plateformes

### Meta / Facebook / Messenger

- Soumettre l'URL publique au Sharing Debugger.
- Vérifier que le crawler lit le titre, la description et la bannière.
- Relever toute erreur de récupération, de redirection, de type MIME ou de taille.
- Si une ancienne image est affichée, demander un nouveau scrape puis refaire le contrôle.

### LinkedIn

- Soumettre la même URL au Post Inspector.
- Vérifier le titre, la description et l'image.
- Noter les avertissements et les éventuelles données mises en cache.

### WhatsApp

- Envoyer l'URL dans une conversation de test autorisée.
- Vérifier le rendu depuis un client réel.
- Refaire le test après un nouveau scrape si le client conserve un ancien aperçu.
- Ne pas considérer l'absence d'aperçu comme une preuve automatique d'un défaut du HTML : le client, le cache et les règles de crawler peuvent intervenir.

### Autres plateformes

Instagram, TikTok et les services tiers ne doivent pas être déclarés compatibles de manière générale. Tester uniquement les surfaces qui prennent effectivement en charge les liens externes et consigner séparément leur résultat.

## Registre des preuves

Pour chaque test, consigner :

| Contrôle | Résultat à enregistrer |
|---|---|
| URL publique HTTPS | URL canonique testée |
| Page anonyme | Code HTTP et éventuelle redirection |
| Image publique | Code HTTP, MIME, dimensions |
| HTML initial | Présence des propriétés OG et Twitter |
| Meta Sharing Debugger | Résultat, date et avertissements |
| LinkedIn Post Inspector | Résultat, date et avertissements |
| WhatsApp réel | Appareil/client et rendu observé |
| Anomalies | Description, capture expurgée et suivi |

Un test non exécuté doit rester marqué « en attente », jamais « réussi ».

## Critères de clôture

La validation publique est terminée uniquement lorsque :

1. La page et la bannière sont accessibles anonymement en HTTPS.
2. Le HTML initial contient les métadonnées attendues et les URL absolues correctes.
3. Le fichier public correspond à la bannière officielle.
4. Les tests Meta et LinkedIn ont été exécutés et leurs résultats consignés.
5. Un partage WhatsApp réel a été observé.
6. Les anomalies restantes sont corrigées ou explicitement acceptées comme limites des plateformes.

## Limites

PACTORA contrôle ses réponses HTTP, son HTML et son image. PACTORA ne contrôle ni le cache, ni les décisions de rendu, ni les règles d'accès des crawlers des plateformes tierces. Une prévisualisation sociale ne peut donc pas être garantie sur toutes les plateformes et toutes leurs surfaces.

## Historique de validation automatisée

### Snapshot initial — HEAD `72d1cb111b96d33e0c4cc03fb2d728e9e1e9dba9`

- Run Pull Request : `49539315438` — succès.
- Run Push : `49539311856` — succès.
- Les contrôles couvraient les migrations, les tests PostgreSQL et sécurité, TypeScript, lint, tests unitaires, build de production et smoke tests Supabase locaux.

### Dernier snapshot vérifié — 15 décembre 2026

- HEAD de la PR #10 : `0d814466e4bbc18ab94e8f80e85753be34b349c5`.
- Run Pull Request : `49544145544` — succès complet.
- Run Push : `49544135253` — succès complet.
- Job « Build and quality checks » : succès ; migrations, intégration PostgreSQL/sécurité, TypeScript, lint, tests unitaires et build de production terminés.
- Job « Supabase Auth, RLS and Storage integration » : succès ; stack Supabase jetable démarrée et smoke tests terminés.
- Aucun job en échec sur ces deux exécutions.

## État de validation publique

- **En attente** : aucune URL HTTPS publique autorisée n'est actuellement disponible pour cette branche.
- **Non exécutés** : Meta Sharing Debugger, LinkedIn Post Inspector et partage WhatsApp réel.
- Aucun résultat de crawler social n'est déclaré réussi.
- La bannière WebP canonique reste l'unique image référencée par Open Graph et Twitter. Les neuf visuels distincts intégrés dans `public/brand/link-preview-variants/` servent aux états et fallbacks des cartes internes ; ils ne remplacent pas la bannière sociale canonique.
- La validation publique et tout déploiement restent soumis à une autorisation explicite. La PR #10 demeure ouverte, en brouillon et empilée sur la PR #9 ; `main` n'est pas modifiée.
