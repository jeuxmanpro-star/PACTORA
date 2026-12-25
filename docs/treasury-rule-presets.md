# Bibliothèque de modèles de rapprochement

Pactora fournit des modèles de départ pour aider à classifier des libellés bancaires et Mobile Money. Les modèles sont copiés dans les règles de l'organisation : ils deviennent ensuite modifiables, désactivables et audités comme les autres règles.

## Sources et périmètre

- [StatementFlow](https://github.com/mariekumba01-bit/statementflow) (MIT) : référence de conception pour les profils de relevés et les exemples CSV Wave, Orange Money, MTN MoMo et Moov. Son propre guide précise que les échantillons sont synthétiques et ne constituent pas des relevés opérateurs certifiés. Pactora ne dépend pas de son API et n'envoie aucun relevé à ce projet.
- [Firefly III](https://github.com/firefly-iii/firefly-iii) (AGPL-3.0) : référence fonctionnelle pour les règles de catégorisation et le traitement réutilisable des transactions. Aucun code AGPL n'est embarqué dans Pactora.
- [ERPNext / Mint](https://github.com/The-Commit-Company/mint) (AGPL-3.0) : référence UX pour la recherche et les suggestions de rapprochement. Aucun code AGPL n'est embarqué dans Pactora.

Les règles Wave, Orange Money, MTN MoMo et Moov sont des modèles génériques basés sur les noms de fournisseurs et des libellés d'exemple. Elles ne sont ni affiliées ni certifiées par ces opérateurs. Les termes réels varient selon le pays, le produit, le canal et la version de l'export.

## Garde-fous

- La devise d'importation reste celle du compte choisi ; aucune devise n'est devinée.
- Une règle ne valide jamais un rapprochement et ne crée jamais de paiement ou d'écriture comptable.
- Un modèle peut être lié à un compte précis ou à tous les comptes.
- Les modèles globaux sont en lecture seule côté client ; seul le RPC contrôlé peut les copier vers une organisation.
- Les montants, les sens et les dates incertains sont rejetés plutôt que corrigés silencieusement.
- Les performances du parseur ne sont pas garanties sur des relevés réels sans validation sur les fichiers propres à l'utilisateur.

## Formats CSV actuellement pris en charge

Le parseur Pactora accepte les séparateurs virgule, point-virgule et tabulation, les BOM UTF-8, les guillemets CSV, les en-têtes dans les dix premières lignes, les dates ISO et JJ/MM/AAAA, les montants signés et les colonnes séparées débit/crédit. Il reconnaît des structures fréquentes de Wave / FCFA, Orange Money, MTN MoMo et relevés débit/crédit.

La détection du profil décrit la structure reconnue ; elle ne prouve pas l'authenticité du document ni l'identité de l'émetteur. Toujours comparer l'aperçu au relevé source avant import.
