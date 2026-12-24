# PACTORA Forms — formulaires et sondages

## Première version livrée

Le module interne `src/app/app/[organizationId]/forms` permet aux membres actifs d'une organisation de créer des formulaires et de les modifier. La structure versionnée est JSON et chaque question possède un identifiant stable.

Types de questions disponibles dans cette première tranche :
- Texte court et texte long
- Adresse e-mail et nombre
- Choix unique et choix multiples
- Question obligatoire ou facultative
- Réorganisation des questions
- Prévisualisation, sauvegarde en brouillon et publication

## Publication et réponses

Les formulaires publiés reçoivent un slug aléatoire de 144 bits et une page publique `/f/[slug]`. Les réponses sont validées côté serveur et de nouveau dans la fonction SQL de soumission. Les réponses sont conservées dans `organization_form_submissions`, visibles uniquement aux membres actifs de l'organisation. L'espace résultats affiche les 500 réponses les plus récentes et permet l'export CSV.

Le public n'a pas d'accès direct aux tables : les fonctions RPC publiques ne renvoient que le formulaire publié et acceptent les réponses pour un slug publié. Les corps sont limités à 70 Ko au niveau HTTP et à 64 Ko au niveau base de données.

## Sécurité et limites restantes

- La migration `20261224120000_organization_forms_and_submissions.sql` doit être appliquée avant utilisation.
- Aucun système de limitation de débit / anti-spam distribué n'est encore activé sur les formulaires publics.
- Les téléversements de fichiers, CAPTCHA, logique conditionnelle, formulaires multi-pages, thèmes, notifications et analyse graphique sont des évolutions à venir.
- Les données collectées peuvent être personnelles : ajouter une politique de conservation, un texte d'information et des contrôles de suppression/export avant une utilisation à grande échelle.
- Les rôles organisationnels et RLS protègent les données privées; les fonctions RPC sont réservées aux formulaires publiés.

## Recherche et licences

- [SurveyJS Form Library](https://surveyjs.io/form-library/documentation/overview) : moteur de rendu de formulaires JSON sous licence MIT. Piste possible pour un futur moteur de rendu plus riche; la présente version garde son schéma et son backend PACTORA.
- [SurveyJS Studio](https://surveyjs.io/studio) : référence d'architecture pour couvrir création, publication, réponses et analyse. Attention : les composants Creator et Dashboard ont des conditions commerciales distinctes en cas d'intégration personnalisée.
- [Formbricks](https://github.com/formbricks/formbricks) : référence produit pour enquêtes et collecte multi-canal; son cœur est sous AGPLv3, donc pas repris dans le code propriétaire PACTORA.

## Architecture

- `src/lib/organization-forms.ts` : schéma, types de questions et validation des réponses.
- `src/app/api/organizations/[organizationId]/forms` : gestion authentifiée.
- `src/app/api/public/forms/[slug]` : lecture publique et soumission.
- `src/app/f/[slug]` : rendu public.
- `src/app/app/[organizationId]/forms` : constructeur et résultats.
