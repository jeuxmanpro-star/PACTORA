# PACTORA — garde-fou responsive des surfaces publiques

Date : 29 décembre 2026  
Branche : `main`

## Bloc livré

Ajout de `tests/browser/responsive-public-surfaces.spec.ts`.

Le test parcourt les quatre surfaces publiques principales :
- vitrine `/` ;
- connexion `/auth/sign-in` ;
- démonstration interactive `/demo` ;
- atelier commercial de démonstration `/demo/atelier-commercial`.

Chaque surface est chargée à quatre largeurs explicites : 320, 375, 768 et 1280 pixels CSS. Le test vérifie que le document et le corps ne créent pas de défilement horizontal global, et indique la route, la largeur et les dimensions mesurées en cas d'échec.

Le test tourne dans les projets navigateur desktop et mobile déjà configurés. Il n'ajoute aucune dépendance : Playwright est déjà installé et utilisé par la suite navigateur.

## Référence de conception

WCAG 2.2, critère 1.4.10 (Reflow), demande une présentation sans perte d'information ni défilement bidimensionnel général à 320 pixels CSS, sauf contenus dont la nature nécessite un affichage bidimensionnel. Référence : https://www.w3.org/WAI/WCAG22/Understanding/reflow

Les tests automatisés ne remplacent pas une vérification manuelle du zoom, de l'ordre de lecture, des interactions tactiles et des composants complexes. Playwright le précise dans sa documentation : https://playwright.dev/docs/accessibility-testing

## Validation

- Commit du test : `f5810f9f262bff968fe42ab9c835131066396a59`.
- CI associée au commit : run `52499723546`, état `pending` au moment de la rédaction.
- Aucun résultat vert n'est annoncé avant la fin du run.
- Aucun déploiement n'a été déclenché.
