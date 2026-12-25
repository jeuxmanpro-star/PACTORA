# PACTORA — Génération de codes

## QR Code

Le studio `src/app/app/[organizationId]/qr-studio` génère des QR Codes depuis le navigateur avec la bibliothèque `qrcode`. Il propose quatre niveaux de correction d'erreur (L/M/Q/H), des couleurs personnalisées, un aperçu et des exports PNG/SVG. Le contenu n'est pas transmis au serveur.

La limite d'entrée est bornée à 2 953 octets, soit la capacité maximale d'un QR Code version 40 avec correction L. Les niveaux de correction supérieurs peuvent avoir une capacité utile plus faible : l'encodeur refuse alors le contenu trop long et affiche une erreur plutôt que de produire un résultat incomplet.

## Studio Code 39 (moteur natif + interface)

Le module `src/lib/code39.ts` fournit un encodeur Code 39 déterministe et un rendu SVG autonome. Il accepte les lettres A–Z, les chiffres, l'espace et les caractères Code 39 standard. Les entrées minuscules sont normalisées en majuscules. Les caractères non pris en charge sont rejetés explicitement.

### Capacités

- Encodage des symboles de départ et d'arrêt.
- Largeurs étroites / larges selon la symbologie Code 39.
- Caractère de contrôle Mod-43 facultatif.
- Génération SVG avec zone de silence, hauteur et texte lisible configurables.
- Échappement XML du libellé et validation des dimensions.

### Limites et prochaine intégration

Code 39 est un moteur de génération, pas encore un lecteur caméra, un système d'impression d'étiquettes ou une génération en lot. Le studio QR et Code 39 sont deux outils distincts. Les prochains formats à intégrer sont Code 128 et EAN-13, avec validations et règles métier propres à chaque symbologie.
