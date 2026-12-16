# Vérification d’intégrité des versions privées

Chaque nouvelle version du coffre privé reçoit une empreinte SHA-256 calculée côté serveur au dépôt. Depuis le détail d’un document actif, un membre actif de l’organisation peut demander une vérification à la demande.

Le serveur relit les octets depuis le bucket privé, recalcule SHA-256 et compare le résultat à l’empreinte immuable enregistrée. Le résultat est présenté comme vérifié ou comme anomalie ; une version historique sans empreinte de référence est explicitement non vérifiable. L’opération est inscrite dans `audit_logs` avec l’identifiant de version, l’algorithme et le booléen de correspondance, sans copier le contenu du fichier ni exposer l’empreinte dans le journal.

Cette fonction vérifie l’intégrité des octets actuellement stockés par rapport à l’empreinte enregistrée. Elle ne prouve ni l’identité du déposant, ni la date légale de création, ni la validité juridique du document, ni l’authenticité d’une signature électronique. Une preuve publique ou un certificat tiers nécessitera un flux distinct.
