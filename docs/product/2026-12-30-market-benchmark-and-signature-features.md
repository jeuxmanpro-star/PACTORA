# PACTORA — étude concurrentielle, différenciation et feuille de route produit

Date : 30 décembre 2026  
Dépôt : `jeuxmanpro-star/PACTORA` · branche `main`

## Décision exécutive

PACTORA doit rester une plateforme universelle de pilotage d'entreprise et d'activité, multilingue et multi-pays. Il ne faut pas la transformer en clone d'un ERP existant ni multiplier les fonctions sans cohérence.

La proposition de valeur recommandée :

> PACTORA relie les documents, les personnes, les engagements, les opérations et l'argent dans un même système traçable — puis aide l'équipe à décider et à agir avec contrôle.

Les fonctions existantes doivent être terminées, fiabilisées et reliées avant d'ajouter un grand nombre de nouveaux modules.

## 1. Recherche de marché et homonymes

La recherche publique effectuée le 30 décembre 2026 a identifié deux produits distincts utilisant déjà le nom Pactora :

- **pactora.fr** se présente comme un produit d'analyse juridique de contrats : extraction de clauses, détection des risques, réécriture suggérée, score de risque, email de négociation, workflows d'équipe et suivi des obligations. Ses pages publiques déclarent aussi des fonctions de confidentialité et précisent que les analyses IA sont indicatives, pas des avis juridiques certifiés.
- **pactoratech.com** se présente comme une plateforme d'intelligence contractuelle et d'appels d'offres, avec RAG, analyse de conformité, copilot documentaire et workflows multi-agents.

Ces sites ne sont pas le produit de ce dépôt. Leur existence crée un risque de confusion de marque, de référencement, de nom de domaine et potentiellement de marque déposée. **Ne pas acheter pactora.net ou un autre domaine sur la seule base d'une ancienne vérification de disponibilité.** Avant paiement, faire une recherche de marques dans les territoires de lancement, vérifier les sociétés/produits homonymes et obtenir un avis juridique. Un domaine libre n'est pas une autorisation d'utiliser une marque.

## 2. Benchmark fonctionnel

### Odoo

La gamme officielle Odoo couvre site web, e-commerce, CRM, ventes, point de vente, abonnements, comptabilité, facturation, dépenses, documents, signature, inventaire, achats, fabrication, maintenance, qualité, RH, projets et support.

À retenir pour PACTORA :
- parcours liés de la piste commerciale à la facture et au paiement ;
- catalogue et inventaire connectés aux achats et aux ventes ;
- abonnements et renouvellements ;
- portail client et documents signés ;
- support et suivi après-vente.

Source : https://www.odoo.com/page/all-apps

### ERPNext / Frappe

ERPNext documente comptabilité, multi-devises, comptes clients/fournisseurs, immobilisations, achats, ventes, CRM, stock, entrepôts, lots/séries, fabrication, projets, feuilles de temps, RH et paie.

À retenir :
- chaîne Procure-to-Pay et Order-to-Cash ;
- gestion de stock et coût de revient ;
- projets, temps passé et rentabilité ;
- rapports financiers et multi-sociétés.

Sources :
- https://frappe.io/erpnext
- https://github.com/frappe/erpnext

### Dolibarr

Dolibarr couvre CRM/ERP, contacts, fournisseurs, devis, commandes, factures, stocks, agenda, RH, comptabilité, gestion documentaire et fabrication. Le projet est distribué sous GPL-3-or-later.

À retenir :
- expérience modulaire et activable selon le besoin ;
- parcours PME/freelance ;
- agenda et gestion commerciale accessibles dans un même outil.

Source : https://github.com/Dolibarr/dolibarr

### Zoho One

Zoho One relie CRM, finance, inventaire, paie, projets, sprints, tableaux de bord, automatisations, formulaires, signatures et applications de collaboration. Ses workflows officiels montrent notamment le passage d'une opportunité gagnée à un projet, puis aux tâches, au temps passé et à la facturation.

À retenir :
- données et workflows inter-applications ;
- tableaux de bord personnalisables ;
- automatisations événementielles ;
- gestion du travail et de la relation client ensemble.

Sources :
- https://www.zoho.com/one/resources.html
- https://www.zoho.com/one/features/workflows.html
- https://www.zoho.com/one/plan-details.html

### Produits spécialisés et IA

- **pactora.fr** : la revue contractuelle, le risque et les obligations sont des fonctions à comparer et non un positionnement à copier.
- **pactoratech.com** : l'intelligence documentaire et les appels d'offres confirment l'intérêt du RAG et des workflows agentiques.
- **Libre WebUI** : espace IA auto-hébergé, connecteurs de modèles, recherche documentaire hybride avec citations, artefacts et tâches isolées ; licence Apache-2.0 annoncée par le projet. C'est une référence d'architecture, pas un composant à brancher directement dans le workspace sans audit d'isolation multi-tenant.
  - https://github.com/libre-webui/libre-webui
- **Open WebUI / LibreChat** : comparatifs publics des fonctions de knowledge/RAG, outils, multi-modèles et collaboration. Les licences et conditions d'usage doivent être vérifiées au moment d'intégrer une dépendance.
  - https://docs.openwebui.com/alternatives/librechat/

## 3. État réel dans le dépôt — ne pas reconstruire ce qui existe

Le code consulté contient déjà :

| Domaine | État observé |
|---|---|
| Organisations, identité, membres et rôles | Présent |
| CRM et contacts | Présent |
| Devis, factures, paiements, créances | Présent |
| Comptabilité, trésorerie, budgets, dépenses | Présent |
| Achats, fournisseurs et contrats | Présent |
| Documents privés, versions, signature et vérification | Présent |
| Tâches et notifications | Présent |
| Agenda mensuel | Présent : tâches, factures et obligations contractuelles |
| Analytique | Présent : 12 mois, KPI, ventes/charges, aires, courbes, barres, empilé, anneau, heatmap, export CSV et historique |
| Feedback | Présent : catégorie, note, message, historique personnel |
| PACTORA Pulse | Présent en bêta : score explicable, sous-scores et limites affichées |
| PACTORA Signal | Présent : actions prioritaires issues des données financières et engagements |
| Studios PDF, image, signature, QR et code-barres | Présents |
| Thèmes, identité visuelle, chargements, animations, PWA | Présents dans plusieurs couches du workspace |

La présence d'un écran ou d'un module n'atteste pas de sa recette complète. Les routes de calendrier et d'analytique consultées ont des limites explicites : l'agenda actuel rassemble les échéances enregistrées mais ne gère pas encore les rendez-vous libres, événements récurrents ou invitations externes. PACTORA Pulse est une bêta et son propre texte précise qu'il n'intègre pas encore les dettes fournisseurs, échéances contractuelles et engagements hors trésorerie.

## 4. Les cinq capacités de niveau marché à achever

Ces cinq axes reprennent les attentes récurrentes des ERP et suites de gestion, en les intégrant dans l'architecture existante plutôt qu'en copiant un produit complet.

### A. Cycle commercial complet
CRM → opportunité → devis → validation → facture → paiement → reçu → rapprochement → relance.

À finir : statuts cohérents, modèles, relances paramétrables, portail client, paiements réels par fournisseurs autorisés, récurrence et avoirs, rapports d'impayés. Aucun paiement ne doit être simulé.

### B. Finance et pilotage multi-entités
Grand livre, journaux, rapprochements, comptes clients/fournisseurs, budgets, trésorerie prévisionnelle, multi-devises et consolidation contrôlée.

À finir : revue comptable par pays, périodes verrouillées, piste d'audit, rapprochement bancaire importé, traitement des écarts, dettes et échéanciers. Ne pas prétendre à une conformité fiscale universelle sans règles par pays.

### C. Travail, projets et ressources
Projets, tâches, sous-tâches, dépendances, jalons, vues liste/kanban/Gantt, temps passé, capacité, commentaires et fichiers liés.

À finir : liens fiables entre tâches, contrats, achats et facturation ; permissions ; rappels ; vues équipe et charge.

### D. Documents, contrats et conformité
Coffre documentaire, OCR, recherche, versions, comparaison, extraction de clauses, obligations, signatures, preuve, rétention et export.

À finir : index documentaire multi-fichiers avec citations de pages, politique de conservation par organisation, journal d'accès, validation humaine des analyses IA et suivi des renouvellements.

### E. Écosystème, automatisations et service
Marketplace de modules, API, webhooks, formulaires, support, base de connaissances, import/export, intégrations email/calendrier/stockage et automatisations.

À finir : catalogue d'intégrations vérifiées, gestion des secrets, retries idempotents, logs, limites d'usage, centre d'aide et support avec statut des demandes.

## 5. Six fonctions signatures PACTORA

Les noms ci-dessous sont des noms de travail produit ; ils doivent faire l'objet d'une recherche de marque avant commercialisation.

1. **PACTORA Flow** — chaîne de travail sans rupture. Relie CRM, devis, achats, tâches, contrats, factures et encaissements. Chaque étape déclenche une prochaine étape contrôlée et visible.
2. **PACTORA Pulse** — santé opérationnelle expliquée. Score par dimensions, tendance, qualité/couverture des données, causes et recommandations. Un score absent ou incomplet doit rester absent, jamais être inventé.
3. **PACTORA Signal** — radar des prochaines actions. Détecte les échéances, créances, anomalies et opportunités ; explique chaque signal, cite le module source et propose une action réversible ou une validation.
4. **PACTORA Vault** — coffre de confiance. Versions, preuves, signatures, empreintes, droits, rétention et historique des accès ; un dossier peut être exporté avec son dossier de preuves.
5. **PACTORA Bridge** — connecteur universel. API, webhooks, imports/exports, connecteurs régionaux et internationaux, mapping de données et reprise sur erreur, avec isolation tenant.
6. **PACTORA Trace** — signature distinctive recommandée. Une chronologie probante unique d'une opération, de sa première demande jusqu'à sa clôture : qui a demandé, quel document a servi, qui a validé, quelles tâches ont été exécutées, quelle facture/paiement est lié, quelles preuves ont été produites. Chaque élément renvoie à son enregistrement source et à son événement d'audit. Aucune donnée ne doit être dupliquée ou réécrite par l'IA.

**PACTORA Trace est la fonction qui doit faire reconnaître la marque.** Beaucoup de logiciels gèrent les modules ; PACTORA doit rendre visible et vérifiable le fil complet d'une opération à travers tous les modules.

## 6. PACTOR-AI — architecture cible

Un assistant officiel unique suffit. Nom produit : **PACTOR-AI Core**. Il peut utiliser des modèles open-weight interchangeables selon les ressources disponibles ; ne pas présenter un modèle tiers comme un modèle entraîné par PACTORA.

Architecture recommandée :
- UI chat PACTORA native, pas une seconde plateforme IA indépendante ;
- passerelle d'inférence côté serveur, modèle local prioritaire si matériel disponible ;
- RAG tenant-scoped, citations de documents et de lignes de données ;
- outils métier déclarés dans un registre, chacun avec schéma, permission, limites et journal ;
- séparer lecture, préparation et exécution ;
- prévisualiser les changements ; exiger une confirmation humaine pour émission, envoi, signature, paiement ou suppression ;
- clé service-role jamais exposée au modèle ; aucun SQL arbitraire, shell ou accès direct au stockage ;
- quotas, rate limits, idempotence, délais, arrêt d'urgence et tests d'injection indirecte.

Le dépôt a déjà un endpoint compatible OpenAI et une lecture métier/documentaire limitée, mais l'assistant est actuellement en lecture seule. Le modèle Qwen4-35B-A3B retenu dans l'audit précédent est un candidat de benchmark, pas un choix de déploiement irrévocable : comparer aussi des variantes plus petites (par ex. 7B/14B) sur du matériel réel, en français/anglais, avec qualité, latence et coût mesurés. Aucun fournisseur IA externe ne doit demander à chaque utilisateur de créer une clé API personnelle.

Références :
- https://huggingface.co/Qwen/Qwen4-35B-A3B
- https://ollama.com/library/qwen4:35b-a3b
- https://docs.vllm.ai/en/latest/features/tool_calling/
- https://genai.owasp.org/llmrisk/llm062025-excessive-agency/

## 7. Réutilisation open source : choix et précautions

| Besoin | Projet / licence observée | Décision |
|---|---|---|
| Composants accessibles | shadcn/ui, MIT | Réutiliser les patterns et composants compatibles avec le design system existant |
| Calendrier visuel | FullCalendar Standard, MIT | Évaluer pour les vues agenda avancées ; garder les fonctions Premium hors scope sans licence commerciale |
| ERP métier de référence | ERPNext, GPL-3.0 | Étudier les workflows et les tests ; ne pas copier du code dans l'application propriétaire sans analyse de licence |
| ERP/CRM PME de référence | Dolibarr, GPL-3-or-later | Étudier les parcours ; ne pas importer du code GPL sans décision juridique |
| Chat/RAG local | Libre WebUI, Apache-2.0 annoncé | Étudier les patterns et éventuellement les composants isolés ; auditer auth, multi-tenant et dépendances |
| Visualisations | SVG natif déjà présent + chart geometry maison | Garder un rendu léger ; ajouter une dépendance seulement si elle apporte une fonction non couverte |

Sources :
- https://github.com/shadcn-ui/ui
- https://fullcalendar.io/docs/react
- https://fullcalendar.io/license
- https://github.com/frappe/erpnext
- https://github.com/Dolibarr/dolibarr
- https://github.com/libre-webui/libre-webui

Réutiliser une architecture, une API ou un composant sous licence compatible est préférable à copier une application complète. Vérifier chaque licence, dépendance transitive, marque, icône, police et asset avant redistribution.

## 8. Ordre de livraison pour atteindre une vraie version commerciale

### P0 — CI et sécurité
- Corriger toute erreur de type/test ; CI verte sur un SHA précis.
- Auditer chaque RPC SECURITY DEFINER, ses grants et son contrôle interne.
- Vérifier isolation entre deux organisations, rôles, fichiers privés, signatures, webhooks et exports.
- Activer les protections Auth nécessaires et refaire les contrôles Supabase.
- Tester sauvegarde, restauration, rate limits, secrets, dépendances et en-têtes.

### P1 — Expérience et performance
- Une seule couche visuelle documentée ; retirer les règles CSS contradictoires et doublons après tests de capture.
- Charger à la demande les éditeurs lourds (PDF, image, OCR, XLSX/PPTX).
- Mesurer Core Web Vitals, taille JS, routes lentes et requêtes Supabase.
- Recette mobile, clavier, lecteur d'écran, contraste, reduced-motion et erreurs/états vides.
- Favicon, icônes PWA, social preview, métadonnées et SEO multi-langue vérifiés sur les routes publiques.

### P2 — Fonctionnalités différenciantes
- PACTORA Trace sur les entités et événements déjà existants, sans nouvelle source de vérité.
- Compléter PACTORA Pulse avec les dettes et engagements disponibles ; documenter les limites de calcul.
- Agenda : rendez-vous libres, récurrence, invitations et rappels avec permissions.
- Projets/temps, inventaire, abonnements et support selon la demande réelle des clients.
- PACTOR-AI RAG et actions approuvées.

### P3 — Publication et exploitation
- Créer un projet Supabase production distinct de `pactora-dev`.
- Fournisseur email transactionnel et domaine expéditeur vérifié.
- Staging, smoke tests, monitoring, alertes, sauvegardes et test de restauration.
- Domaine choisi après contrôle juridique et registrar en temps réel ; DNS/TLS ; Supabase Auth redirect URLs.
- Déploiement Vercel du SHA validé et test de parcours complet en production.

## 9. Critères d'acceptation

Une phase n'est « terminée » que si :
1. code livré sur `main` avec commit identifiable ;
2. typecheck, lint, tests et build exécutés ;
3. CI du SHA vert ;
4. aucune permission élargie sans tests négatifs ;
5. les parcours impactés sont testés avec au moins deux organisations et les rôles concernés ;
6. le rapport précise ce qui est réellement actif, ce qui est bêta et ce qui reste bloqué.

Le pourcentage global doit être recalculé par domaines pondérés et critères vérifiés. Ne pas afficher 80 % sur la base du nombre de fichiers, de routes ou d'écrans.


## 8. Complément de veille — 30 décembre 2026

La recherche exacte du nom a permis d'ouvrir et de comparer des pages produit supplémentaires. Ces produits sont indépendants du présent dépôt.

### Pactora.uk — revue contractuelle et préparation de négociation

Les pages publiques décrivent :
- analyse orientée par le rôle de la partie (acheteur/fournisseur), le montant du contrat, la taille de l'équipe et la capacité de support ;
- extraction du montant, de la durée, du plafond de responsabilité, du droit applicable et du type de données ;
- analyse de 12 familles de clauses, avec texte cité et numéro de page ;
- échelle de négociation en trois positions, scripts prêts à l'emploi, suggestions de redline et export DOCX avec modifications suivies ;
- détection de risques croisés entre clauses et contrôle structurel de pièces annexes manquantes ou de définitions incohérentes ;
- modèles de contrats téléchargeables adaptés à plusieurs juridictions.

Sources : https://www.pactora.uk/ · https://www.pactora.uk/about · https://www.pactora.uk/docs · https://www.pactora.uk/what-we-check · https://www.pactora.uk/templates

**À retenir pour notre produit :** ne pas promettre un score juridique universel. PACTORA peut apporter une revue documentaire explicable et contextualisée, mais les règles juridiques doivent être juridictionnelles, sourcées, datées et soumises à validation humaine. Les preuves de chaque observation doivent pointer vers la version exacte du document et la page source.

### Pactora.ca — boîte de réception commerciale omnicanale

La page publique décrit une boîte de réception unifiée qui surveille plusieurs canaux, prépare automatiquement des réponses commerciales et des estimations, puis laisse l'utilisateur approuver l'envoi depuis WhatsApp. Les canaux mentionnés comprennent email, WhatsApp Business, Telegram et Instagram Direct.

Source : https://pactora.ca/

**À retenir :** la prochaine évolution de PACTORA Communications devrait viser une file d'approbation unifiée et traçable, mais seulement après intégration officielle des fournisseurs, gestion des consentements, révocation des connexions, chiffrement des secrets et journalisation. Aucune réponse IA ne doit partir sans autorisation explicite initiale et politique d'envoi configurable.

### Application mobile Pactora — engagements personnels hors ligne

L'application Android « Pactora: Track Money & Promise » décrit le suivi hors ligne des promesses, objets prêtés/empruntés, sommes prêtées/empruntées, remboursements partiels, rappels, historique par personne, recherche et sauvegarde/restauration.

Source : https://play.google.com/store/apps/details?id=com.pactora.sooubh

**À retenir :** cela recoupe notre espace personnel et nos tâches/engagements. Notre différence doit rester la continuité entre espace personnel et opérations professionnelles, sans mélanger les données ni les autorisations des organisations.

### Synthèse concurrentielle actualisée

| Produit public homonyme | Force visible | Conséquence pour PACTORA |
|---|---|---|
| Pactora.fr | Analyse de risques contractuels, réécriture et suivi des obligations | Renforcer l'analyse documentaire traçable, sans se positionner comme cabinet juridique |
| Pactora.uk | Analyse contextuelle, redlines DOCX, négociation et références de pages | Ajouter citations, versions et contexte de la partie dans le périmètre documentaire |
| Pactora.app | Détection de fuites de revenus et rapprochement contrat/transactions | Faire de PACTORA Trace une piste vérifiable entre contrats, ventes, factures et paiements |
| Pactoratech.com | Intelligence d'appels d'offres, RAG et workflows agentiques | Étudier l'extraction de dossiers d'appels d'offres et la qualification contrôlée |
| Pactora.ca | Inbox omnicanale et réponses commerciales soumises à approbation | Étudier une boîte de réception unifiée avec validation humaine |
| Pactora Android | Engagements personnels et prêts/emprunts hors ligne | Préserver un espace personnel privé, relié mais séparé des organisations |

Cette veille est une observation de pages publiques, pas une vérification des performances réelles, de la sécurité ou de la qualité des produits. Elle ne doit pas être interprétée comme une invitation à reproduire leur code ou leurs marques.


## Vérification registrar — 30 décembre 2026, 13:47 UTC

Recherche de disponibilité effectuée en lecture seule auprès du registrar Vercel (aucune réservation ni commande passée) :

| Domaine | Résultat à cet instant | Prix affiché |
|---|---|---:|
| `pactora.com` | Indisponible | — |
| `pactora.net` | Disponible à l'enregistrement | 13,50 USD / an ; renouvellement affiché au même prix |
| `pactora.bf` | Indisponible | — |
| `pactora.africa` | Indisponible | — |
| `pactora.app` | Indisponible | — |
| `pactora.io` | Indisponible | — |

**Décision recommandée : ne pas acheter `pactora.net` maintenant.** La disponibilité technique est confirmée, mais le risque de confusion est matériel : des services commerciaux distincts exploitent déjà Pactora dans l'analyse contractuelle et la récupération de revenus contractuels. L'OAPI précise que la recherche d'antériorité peut porter sur l'identité ou la similarité, selon les classes de produits/services, et qu'elle est payante. Une disponibilité DNS n'établit donc ni la disponibilité juridique de la marque, ni le droit d'utiliser le nom.

Sources publiques consultées :
- https://pactora.fr/ — analyse contractuelle
- https://www.pactora.uk/ — revue de contrats et négociation
- https://www.pactora.app/ — récupération de revenus contractuels
- https://pactoratech.com/ — intelligence contrats et appels d'offres
- https://oapi.int/proteger-la-pi/recherche-danteriorite/ — procédure officielle de recherche d'antériorité

La prochaine décision raisonnable est de commander une recherche OAPI à l'identique **et** en similarité sur les classes pertinentes (notamment logiciels/SaaS et services commerciaux/financiers selon le périmètre réel), puis de demander un avis juridique sur les territoires de lancement. Aucun domaine n'a été acheté ni relié à Vercel.
