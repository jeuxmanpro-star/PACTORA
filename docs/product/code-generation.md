# PACTORA — Génération de codes

## Code 39 (premier moteur natif)

Le module `src/lib/code39.ts` fournit un encodeur Code 39 déterministe et un rendu SVG autonome. Il accepte les lettres A–Z, les chiffres, l'espace et les caractères Code 39 standard. Les entrées minuscules sont normalisées en majuscules. Les caractères non pris en charge sont rejetés explicitement.

### Capacités

- Encodage des symboles de départ et d'arrêt.
- Largeurs étroites / larges selon la symbologie Code 39.
- Caractère de contrôle Mod-43 facultatif.
- Génération SVG avec zone de silence, hauteur et texte lisible configurables.
- Échappement XML du libellé et validation des dimensions.

### Limites et prochaine intégration

Ce module produit le code-barres, mais ne réalise pas encore la lecture par caméra, la génération en lot, l'impression d'étiquettes ni l'interface utilisateur. Le QR Code relève d'un encodeur distinct et doit être ajouté avec ses propres tests de conformité; il ne faut pas présenter un code-barres linéaire comme un QR Code.
