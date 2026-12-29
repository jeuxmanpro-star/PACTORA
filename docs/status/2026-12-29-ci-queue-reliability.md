# PACTORA — politique de concurrence CI

Date : 29 décembre 2026  
Branche : `main`

## Décision

Le workflow CI garde `cancel-in-progress: false` : une exécution déjà commencée continue jusqu'à son résultat, même si un nouveau commit arrive.

Le groupe de concurrence conserve le comportement GitHub par défaut pour les exécutions en attente : une seule exécution pending est gardée et un push plus récent remplace une exécution pending devenue obsolète. C'est intentionnel sur `main` : le commit courant doit être validé sans faire attendre toute une file de builds complets sur des commits intermédiaires déjà dépassés.

La variante GitHub `queue: max` a été évaluée puis retirée : elle aurait conservé jusqu'à 100 validations pending, mais aurait aussi fait passer des commits obsolètes avant le SHA courant. Les annulations visibles dans l'historique concernent des exécutions pending remplacées, pas l'interruption du run actif.

## Garde-fou

`src/app/ci-workflow-contract.test.ts` protège le comportement : le run actif n'est pas annulé, les commits pending obsolètes ne s'accumulent pas et le workflow ne réactive pas `cancel-in-progress: true`.

Référence GitHub : https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
