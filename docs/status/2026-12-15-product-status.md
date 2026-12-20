# État vérifiable PACTORA — 15 décembre 2026

Cet état est une photographie, pas une estimation globale du produit. Le périmètre final, la pondération des modules et les critères d'acceptation de l'ensemble du SaaS ne sont pas suffisamment définis pour calculer un pourcentage global crédible.

## Intégration et travaux

- `main` au point de départ `b723322` contient le README, pas l'application. Le socle applicatif est proposé dans la PR #1, ouverte.
- La PR #1 décrit des parcours pour organisations, contacts, documents, opérations commerciales, trésorerie, contrats et notifications. Leur présence sur une branche ne prouve ni leur acceptation fonctionnelle, ni leur disponibilité en production.
- Link Preview (#10) et les travaux Sign (#12, #14, #23, #25, #26 et successeurs) sont des PR ouvertes et empilées. Ils ne sont pas intégrés à `main`. Leur état et leurs dépendances doivent être revérifiés avant intégration.
- Les PR #35–#38 proposent notamment l’annulation, un éditeur visuel PDF, la vérification publique et un circuit multi-signataires. Elles restent ouvertes et empilées ; la PR #38 indique que ses tests automatisés et sa revue de sécurité restent à effectuer.
- L'accueil et l'enveloppe de navigation glass de cette branche sont un premier bloc d'interface, pas une refonte complète de tous les formulaires et écrans ni une validation d'accessibilité.
- Les visuels fournis servent de référence ; le SVG du dépôt reste une approximation à faire valider, pas un master officiel.

## Indicateur borné : preuves minimales de lancement

Sur **six jalons de lancement ci-dessous, aucun n'est confirmé comme satisfait dans cette session : 0/6 (0 %)**. Ce chiffre ne mesure ni la quantité de code, ni l'avancement global de PACTORA ; il indique uniquement l'absence de preuve complète pour ces six jalons de lancement choisis ici.

1. Socle applicatif intégré sur `main` après revue et approbation.
2. Parcours prioritaires complets vérifiés dans un Supabase de test réel, avec matrice inter-organisations et données privées.
3. Tests de bout en bout des parcours prioritaires, incluant finance et documents, avec cas d'échec.
4. Validation design/accessibilité multi-navigateurs, thèmes et mobile avec mesures de contraste et performances.
5. Exploitation de lancement vérifiée : surveillance, sauvegardes/restauration, récupération de compte et protection anti-abus.
6. Revue juridique et de sécurité des parcours de signature et de conservation de preuves avant commercialisation de ces fonctions.

## Risques et prochaines étapes

Revoir les PR empilées et converger sans fusion automatique ; tester réellement les parcours du socle ; contrôler les droits/RLS et le stockage ; disposer d'un environnement de staging isolé ; valider la marque et la lisibilité des interfaces. Le pilote Liquid Glass WebGL, ses replis et ses coûts sur mobile nécessitent une validation navigateur ; les tests statiques ne la remplacent pas. Aucune preuve de déploiement de production n'est affirmée ici.
