# PACTORA — fiabilisation de la file CI

Date : 29 décembre 2026  
Branche : `main`

## Problème observé

Les exécutions CI successives de `main` étaient fréquemment annulées avant de produire un résultat exploitable. Le workflow avait déjà `cancel-in-progress: false`, ce qui protège un run en cours, mais GitHub Actions conserve par défaut une seule exécution en attente dans un groupe de concurrence : une nouvelle exécution en attente remplace alors la précédente.

## Bloc livré

- Activation de `queue: max` dans le groupe CI existant.
- Conservation de `cancel-in-progress: false` : les validations déjà commencées ne sont pas interrompues par un push ultérieur.
- Ajout d'un test de contrat Vitest qui protège ces deux réglages.

GitHub documente une file de concurrence pouvant contenir jusqu'à 100 exécutions en attente avec `queue: max`. Au-delà, les exécutions supplémentaires sont rejetées ; ce n'est donc pas une file illimitée. La fonctionnalité n'est pas combinable avec `cancel-in-progress: true`. Référence : https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency

## Validation restante

Le test de contrat sera exécuté par la CI du commit. Il faut ensuite vérifier le résultat du run associé au SHA exact. Ce changement ne rend pas les tests applicatifs verts par lui-même ; il évite surtout de perdre les résultats des validations en attente pendant une série de commits.
