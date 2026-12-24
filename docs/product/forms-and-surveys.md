# PACTORA Forms — formulaires et sondages

## Constructeur et publication
Le module `src/app/app/[organizationId]/forms` permet aux membres actifs d'une organisation de créer des formulaires versionnés, multi-pages et conditionnels. Les questions possèdent des identifiants stables.

Types disponibles : texte court, texte long, e-mail, nombre, choix unique et choix multiples. Les questions peuvent être obligatoires, réordonnées, affectées à des pages et affichées selon des réponses précédentes. Les formulaires sont prévisualisables, sauvegardés en brouillon puis publiés.

Les formulaires publiés reçoivent un slug aléatoire de 144 bits et une page publique `/f/[slug]`. Les réponses sont validées côté serveur et dans la fonction SQL de soumission. Les réponses individuelles sont consultables uniquement par les rôles autorisés de l'organisation et exportables en CSV.

## Sondages et résultats publics
L'éditeur peut activer « Publier les résultats agrégés ». Cette option expose une page `/f/[slug]/results` avec les répartitions des seules questions à choix unique et multiple.
- Les réponses individuelles ne sont jamais renvoyées à la page publique.
- Les réponses libres, e-mails, nombres et autres données personnelles ne sont jamais publiés.
- Le total des participations et le nombre de sélections sont distingués.
- La publication des résultats est désactivée par défaut et doit être activée explicitement par le créateur.

La fonction SQL `get_public_organization_form_results` agrège les résultats côté base et ne renvoie que des comptes par option. La migration `20261224190000_public_form_aggregate_results.sql` doit être appliquée avant activation.

## Protection et limites
Les formulaires publics utilisent un champ-piège et une limitation atomique de soumission. Les réponses sont limitées en taille et validées selon le schéma publié. Les téléversements de fichiers, CAPTCHA, tableaux analytiques avancés, filtres, croisements et export complet paginé restent à construire. Ajouter une politique de conservation, une information claire et des contrôles de suppression/export avant une collecte à grande échelle.

## Architecture
- `src/lib/organization-forms.ts` : schéma, types et validation.
- `src/app/api/organizations/[organizationId]/forms` : gestion authentifiée.
- `src/app/api/public/forms/[slug]` : lecture et soumission publiques.
- `src/app/api/public/forms/[slug]/results` : agrégation publique sans réponses individuelles.
- `src/app/f/[slug]` : formulaire public.
- `src/app/f/[slug]/results` : résultats publics agrégés.
- `src/app/app/[organizationId]/forms` : constructeur et résultats privés.
