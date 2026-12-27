# Burkina Faso — readiness plan for FEC / SECeF

Status: product and integration requirements only. This document does **not** certify PACTORA, provide tax advice, or establish that a generated PDF is a legally certified invoice.

Research checked: 27 December 2026.

## Official context to track

- The DGI announced the launch of the Facture électronique certifiée (FEC) on 6 January 2026, describing it as the successor to the 2017 standardized-invoice regime.
- A DGI communication published in October 2026 states that use of a Système électronique certifié de facturation (SECeF) will be required from 1 January 2027 for taxpayers under the Direction des grandes entreprises (DGE). The communication describes a staged rollout and refers to an approved Unit of Invoicing (UF), Module de Contrôle de Facturation (MCF), or homologation of an eligible in-house solution.
- The DGI's published CGI text for articles 562–564 describes invoice content and standardized-invoice rules. The DGI's FEC/SECeF publications and current applicable texts must be rechecked before implementing or activating any fiscal workflow.

Official references:
- DGI, 6 January 2026: https://dgi.bf/modernisation-du-systeme-de-facturation-au-burkina-faso-une-nouvelle-ere-souvre-avec-la-fec-au-service-des-entreprises-et-de-la-transparence-economique/
- DGI, October 2026 communication on SECeF for DGE: https://dgi.bf/wp-content/uploads/2026/10/COMMUNIQUE-DIRECTRICE-GENERALE-DES-IMPOTS-UTILISATION-OBLIGATOIRE-DES-SECEF-PAR-LES-GRANDES-ENTREPRISES-1.pdf
- DGI, CGI verification: https://dgi.bf/verification/CGI

## Dossier d'homologation du SFE

La procédure officielle DGI précise que l'homologation concerne aussi un SFE développé pour l'usage propre du contribuable : le fait que PACTORA soit un logiciel interne ou SaaS ne dispense donc pas de la procédure si l'on veut l'utiliser comme SFE pour émettre des FEC.

Le dossier SFE comprend notamment le formulaire, le RCCM, l'attestation de situation fiscale, l'affiliation CNSS, les spécifications, le manuel utilisateur, le manuel de contrôle, la brochure, le tableau de conformité, les cas de test, les fichiers d'installation et l'engagement de démonstration au comité. Les pièces doivent être en français. Le délai maximal annoncé est de 20 jours ouvrables après dépôt complet ; l'homologation comprend contrôle administratif et tests techniques de conformité/fiabilité. Toute modification logicielle ultérieure peut nécessiter une nouvelle version déclarée et une nouvelle procédure selon le cadre publié.

Pour PACTORA, le vrai jalon est donc une décision de l'éditeur/porteur sur la candidature SFE, la préparation du dossier, la récupération du protocole MCF et des jeux de tests administratifs, puis la soumission et la réussite de la procédure. Un connecteur MCF non homologué ne suffit pas.

## Non-negotiable product boundary

A PACTORA-generated PDF, a QR code, an internal sequential number, or a thermal printout is not by itself a FEC/SECeF-certified invoice. The UI and API must never label a document "certifié", "conforme DGI", or "FEC" unless the organization is connected to an officially accepted/homologated process and the certification result is verified.

## Data model and integration requirements

1. Keep the existing PACTORA sales document and payment ledgers authoritative for commercial operations.
2. Add a separate fiscal profile per organization only after confirming required official fields and their validation rules. Candidate fields to verify include IFU, legal identity, address, tax regime, DGE/DME classification, and certification equipment/provider reference.
3. Model fiscal issuance as a separate state machine from commercial document status. A commercial invoice may be drafted/issued internally without implying fiscal certification.
4. Persist the certification transaction reference, device/provider identity, issued-at timestamp, response digest, and an immutable response/evidence record only when supplied by the authorized SECeF/UF/MCF integration.
5. Make certification idempotent. Retries must not create duplicate fiscal issuance; use an idempotency key and reconcile uncertain responses before retrying.
6. Do not generate, invent, or locally sign a fiscal authorization number, sticker, QR payload, or certification stamp.
7. Preserve correction, cancellation, credit-note and refund trails as separate append-only events; do not rewrite a certified original invoice.
8. Keep credentials and device secrets outside client code. Enforce tenant scoping and least-privilege server-side access.
9. Provide an explicit "not connected / not certified" state until a supported official integration is configured and verified.
10. Store the source of every jurisdictional rule and the date last reviewed; require legal/accounting review before production activation.

## Delivery phases

- [ ] Confirm each organization's tax regime and whether it falls within the current DGE/DME rollout.
- [ ] Obtain the official technical specification and homologation path for the relevant SECeF / UF / MCF.
- [ ] Decide whether PACTORA integrates with an approved external device/provider or pursues its own homologation.
- [ ] Implement a server-only adapter with request signing/authentication exactly as specified by the authority/provider.
- [ ] Add sandbox contract tests, idempotency/retry tests, timeout reconciliation, tenant isolation and immutable evidence tests.
- [ ] Add UI statuses that clearly distinguish commercial PDF, submitted, certified, rejected, and certification unknown.
- [ ] Complete legal/accounting review and obtain the required approval/homologation before claiming compliance.

## Current PACTORA position

PACTORA has commercial document numbering, invoice/quote workflows, credit notes, refunds, PDF generation, secure receipt sharing and thermal output tooling. Those capabilities are useful foundations but do not establish FEC/SECeF certification. No official SECeF adapter or homologation is claimed by this document.

## Analyse des spécifications techniques officielles publiées (27 décembre 2026)

La page officielle « NOTE FEC » de la DGI publie désormais les pièces suivantes : spécifications des SECeF physiques, spécifications des SFE, procédure d'homologation UF/MCF/SFE et mise en place du comité d'homologation. Les liens directs sont accessibles depuis https://dgi.bf/note-fec/ et https://dgi.bf/facture-electronique-certifie/.

Constats issus des documents techniques DGI :
- La voie SFE est explicitement prévue pour les entreprises et éditeurs qui veulent utiliser un logiciel de facturation interne ; la commercialisation d'un SFE est conditionnée à une attestation de conformité et à un identifiant ISF délivré par la DGI.
- Le SFE doit communiquer automatiquement avec un MCF et ne doit pas émettre une facture dépourvue des éléments de sécurité fournis par le MCF. Les données imprimées et transmises doivent correspondre.
- Le protocole d'échange SFE ↔ MCF, ainsi que le format du QR code et les éléments de sécurité de facture, sont définis par l'Administration dans les spécifications. Il faut obtenir et implémenter exactement ce protocole, pas inventer un endpoint REST ou générer localement un QR de certification.
- Le MCF physique comporte des exigences matérielles et opérationnelles : identification NIM, ports de communication (RS232/USB et éventuellement réseau), horloge, mémoire interne, chiffrement AES-256 CBC des données internes/audit, audit local et distant, compteurs non régressifs, rapports et conservation longue durée.
- La spécification SFE décrit les types de facture (vente, acompte, avoir, export), les articles, taxes, modes de paiement, journal électronique, numérotation, paramètres fiscaux, et les données obligatoires de facture.

Conséquence d'architecture pour PACTORA :
1. La trajectoire réaliste est d'adapter PACTORA comme SFE homologable et de connecter un MCF/UF officiellement admis, pas de prétendre remplacer le matériel fiscal.
2. Créer un adaptateur serveur isolé par fournisseur/modèle MCF, avec une interface de transport série/USB ou réseau selon le protocole officiel réellement remis par la DGI.
3. Garder les factures commerciales et les écritures PACTORA séparées du statut fiscal certifié. La transaction de certification doit être idempotente et append-only.
4. Bloquer l'émission « certifiée » tant que l'identifiant ISF, le MCF/UF autorisé, les clés/paramètres fournis officiellement et les tests de conformité ne sont pas validés.
5. Demander à la DGI/au comité d'homologation le dossier complet d'annexes, les protocoles de communication détaillés, les vecteurs de test, le format des rapports et les modalités de certification des SFE logiciels.

Le communiqué DGI du 28 octobre 2026 confirme l'obligation effective du SECeF pour les contribuables DGE à compter du 1er janvier 2027. Les textes évoquent également les contribuables DME, mais ce communiqué ne donne pas la même date d'entrée en vigueur pour toutes les DME : l'interface doit donc distinguer le régime et la date applicables à chaque organisation, après vérification auprès de la DGI.

Sources officielles :
- Note FEC et liens vers les spécifications : https://dgi.bf/note-fec/
- Documents FEC : https://dgi.bf/facture-electronique-certifie/
- Communiqué DGE du 28 octobre 2026 : https://dgi.bf/wp-content/uploads/2026/10/COMMUNIQUE-DIRECTRICE-GENERALE-DES-IMPOTS-UTILISATION-OBLIGATOIRE-DES-SECEF-PAR-LES-GRANDES-ENTREPRISES-1.pdf

