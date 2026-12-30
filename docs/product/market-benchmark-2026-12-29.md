# Benchmark produit et risques de marque — 29 décembre 2026

## 1. Collision du nom PACTORA

Une recherche publique identifie plusieurs services distincts utilisant déjà le nom Pactora :

- **Pactora.fr** : analyse de contrats par IA, détection de clauses à risque, suggestions de négociation, workflows de revue et suivi d'obligations.
- **Pactora.app** : récupération de revenus sur les contrats, remises, claims, déductions et écarts de prix, avec worklists de rapprochement.
- **Pactoratech.com** : intelligence contractuelle et appels d'offres, extraction de clauses, analyse d'éligibilité, conformité et agents IA.

Ces résultats rendent la vérification OAPI / marchés cibles prioritaire. La disponibilité d'un domaine ne prouve ni la disponibilité d'une marque ni l'absence de risque de confusion. Ne pas engager de frais ni annoncer une validation juridique avant une recherche d'antériorité professionnelle.

Sources publiques consultées le 29 décembre 2026 :
- https://pactora.fr/
- https://www.pactora.app/
- https://pactoratech.com/

## 2. Benchmark fonctionnel

### ERPNext

ERPNext couvre les comptes, factures, ventes, achats, stock, projets, POS, RH, paie, support, actifs et personnalisation low-code. Son approche intéressante est la continuité des transactions : une opération métier alimente les registres financiers et les indicateurs correspondants.

Sources :
- https://docs.frappe.io/erpnext/introduction
- https://frappe.io/erpnext
- https://docs.frappe.io/erpnext/projects-introduction

### Odoo

Odoo relie CRM, e-commerce, comptabilité, stock, point de vente, projets, signature et site web. Son application comptable ajoute rapprochement bancaire, budgets, gestion d'actifs, rapports et analytique. Son modèle commercial facture les plans et certains services d'hébergement ; il ne faut pas supposer que toutes ses fonctions premium sont gratuites.

Sources :
- https://www.odoo.com/page/about-us
- https://www.odoo.com/documentation/20.0/applications/finance/accounting.html
- https://www.odoo.com/pricing

### Zoho One

Zoho One regroupe CRM, finance, inventaire, paie, projets, contrats, automatisations et un écosystème d'extensions. Ses workflows illustrent l'intérêt de relier une soumission client, une action CRM, une facture, un paiement et une réconciliation plutôt que de multiplier les écrans isolés.

Sources :
- https://www.zoho.com/one/
- https://www.zoho.com/one/resources.html
- https://www.zoho.com/one/features/workflows.html

## 3. Ce que PACTORA possède déjà ou vient de commencer

- CRM, ventes, devis/factures, reçus, dépenses, trésorerie, créances, achats, fournisseurs et portail fournisseur.
- Studio analytique avec plusieurs visualisations et PACTORA Pulse, un indicateur opérationnel bêta.
- Gestion des tâches avec vues liste, Kanban et calendrier des tâches.
- Chat d'équipe, notifications, automatisations, API développeur et webhooks.
- Coffre documentaire privé, OCR, format .pact, marketplace, signature et vérification.
- PACTOR-AI Core : première interface conversationnelle en lecture seule, avec un contexte financier borné et un fournisseur externe configurable côté serveur.
- Une nouvelle tranche en préparation ajoute un agenda transversal des échéances de tâches et de factures ainsi qu'une collecte privée de feedback organisationnel.

Les points ci-dessus ne signifient pas que chaque module a été intégralement validé de bout en bout ou qu'il est prêt pour la production.

## 4. Gaps prioritaires à auditer / construire

1. **Calendrier universel** : rendez-vous indépendants des tâches, événements internes, invitations, rappels, récurrence, disponibilité, fuseaux horaires et synchronisation externe Google / Outlook.
2. **Feedback et support** : boîte de triage admin, statut, responsable, réponse, pièces jointes sûres, SLA et historique. La collecte seule ne remplace pas un helpdesk.
3. **Stock / inventaire / POS** : catalogue d'articles, entrepôts, mouvements, inventaires, seuils de réapprovisionnement, lots/séries et vente au comptoir si les segments ciblés le nécessitent.
4. **RH et actifs** : employés, absences, présence, paie, actifs immobilisés et amortissements, avec les obligations locales correspondantes.
5. **Finance** : comptabilité de bout en bout, rapprochement bancaire fiable, comptes fournisseurs, budgets, fiscalité locale, clôtures et états financiers certifiables.
6. **PACTOR-AI** : lecture documentaire avec citations et contrôle d'accès par version, outils typés, approbations humaines, idempotence, audit, quotas et tests d'injection.
7. **Intégrations Afrique de l'Ouest** : Mobile Money et banques par pays, facturation électronique / fiscalité locale, import de relevés et fonctionnement réseau dégradé.

## 5. Règle d'exécution

Ne pas cloner une suite ERP entière dans le dépôt. Réutiliser les patterns éprouvés et les bibliothèques open source selon leurs licences, puis livrer des tranches verticales qui relient écran, API, base, RLS, audit et tests. Toute comparaison concurrentielle doit être traduite en critères d'acceptation mesurables et adaptée aux usages, aux devises, à la connectivité et à la réglementation des marchés visés.
