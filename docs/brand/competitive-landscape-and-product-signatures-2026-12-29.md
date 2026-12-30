# PACTORA — veille concurrentielle et différenciation de marque

Date de recherche : 29 décembre 2026

## Résultat essentiel : le nom « Pactora » est déjà fortement occupé

La recherche publique fait apparaître plusieurs produits distincts utilisant exactement ou presque le nom Pactora. Plusieurs sont dans les catégories mêmes que PACTORA veut adresser (contrats, documents, IA, collaboration, engagements). Le risque est donc à la fois juridique, SEO, confusion des utilisateurs et difficulté d'obtenir un domaine distinctif.

| Marque / présence | Positionnement observé | Capacités visibles | Conséquence pour PACTORA |
| --- | --- | --- | --- |
| [pactora.fr](https://pactora.fr/) | Analyse juridique de contrats par IA | Détection de clauses à risque, réécriture suggérée, score de risque, emails de négociation, workflows d'équipe, obligations et alertes, plusieurs langues | Chevauchement direct sur contrats + IA. Risque de confusion important en francophonie. |
| [pactora.app](https://www.pactora.app/) | Revenue recovery et contrôle de contrats | Rapprochement claims/rebates/deductions/credits, règles de prix et éligibilité, exceptions motivées, worklists, exports et suivi mensuel | Chevauchement direct sur gestion commerciale/contrats/finance. |
| [pactoratech.com](https://pactoratech.com/) | Contract & Tender Intelligence | Extraction de clauses, risques, obligations, qualification d'appels d'offres, conformité, RAG, vector search et agent workflows | Très proche de la vision IA documentaire et contractuelle. |
| [pactora.uk](https://www.pactora.uk/) | Contract review pour fondateurs et freelances | Revue de contrat, analyse de risques par clause, citations exactes et pages, recommandations de négociation contextualisées | Concurrence directe sur la revue documentaire et l'assistant contractuel. |
| [pactora.ca](https://pactora.ca/) | Assistant commercial omnicanal | Surveillance email, WhatsApp/Telegram/Instagram, brouillons de réponse, devis et validation humaine en un clic | Référence forte pour la boîte de réception unifiée et les actions soumises à approbation. |
| [pactorasign.com](https://pactorasign.com/) | Signature électronique | Modèles de contrats, liens de signature, suivi de statut, signatures tapées ou dessinées | Référence pour le cycle de signature et le suivi. |
| [Google Play — Pactora: Track Money & Promise](https://play.google.com/store/apps/details?id=com.pactora.sooubh) | Application mobile de suivi personnel | Promesses, objets prêtés/empruntés, transactions et rappels, fonctionnement hors ligne | Le nom est également utilisé dans les stores mobiles et la catégorie engagements. |
| [GitHub — joinpactora/pactora-app](https://github.com/joinpactora/pactora-app) | Réseau de collaboration créative | Mise en relation, équipes, pactes signés et partage de revenus | Présence d'une autre marque logicielle et d'un dépôt public avec le nom. |

Cette veille n'est pas une recherche juridique exhaustive ni une vérification de disponibilité de domaines. Elle ne remplace pas les recherches de marques dans les territoires de commercialisation (OAPI, EUIPO, UKIPO, USPTO, WIPO) et les contrôles de registrar/WHOIS.

## Fonctionnalités à benchmarker — sans copier les marques ni leur code propriétaire

### Six signatures produit proposées pour PACTORA

1. **PACTORA Pulse** — score de santé opérationnelle expliqué par ses facteurs, sa période, la fraîcheur des données et les limites de couverture. Aucun score opaque ou inventé.
2. **PACTORA Signal** — trois priorités d'action maximum, motivées par des faits vérifiés, avec un lien vers la donnée source.
3. **PACTORA Accord Graph** — graphe vivant reliant contrats, obligations, devis, factures, paiements, contacts, projets et preuves. Une modification doit montrer les conséquences sur les objets liés.
4. **PACTORA Evidence Trail** — chaque décision, document, rapprochement ou résultat IA conserve sa source, sa version, son auteur, sa date et les validations humaines.
5. **PACTORA Approval Inbox** — boîte unique des propositions préparées par PACTOR-AI et les automatisations : brouillon de facture, relance, réponse, changement ou rapprochement. Rien d'externe n'est envoyé et aucune donnée métier n'est modifiée sans validation explicite.
6. **PACTORA Context Engine** — signature centrale : une question sur l'activité ou un document peut remonter aux preuves et objets métiers autorisés, expliquer les relations, proposer une action et afficher un aperçu vérifiable avant confirmation. C'est la différence recherchée : une IA qui comprend le contexte de l'organisation, pas seulement un chatbot généraliste.

Ces signatures sont des propositions de différenciation produit, pas des fonctionnalités toutes livrées. Les fonctions déjà présentes dans le dépôt doivent être consolidées et testées avant de les présenter comme disponibles.

## Ordre de construction recommandé

1. Consolider PACTOR-AI Core en lecture seule, avec moteur auto-hébergé, citations et accès documentaire strictement tenant-scoped.
2. Créer un pipeline d'ingestion documentaire sécurisé et un index de recherche par organisation.
3. Ajouter des propositions d'actions dans Approval Inbox, puis confirmation explicite, idempotence et journal d'audit.
4. Développer Accord Graph à partir des relations de données déjà présentes, pas une deuxième base parallèle.
5. Relier Signal et Pulse aux preuves, période et couverture des données.
6. Ajouter progressivement les flux de signature et de messagerie après étude des intégrations, exigences légales et coûts.

## Architecture IA retenue pour l'étape actuelle

Le modèle de référence proposé est Qwen3.5-35B-A3B avec un serveur privé Ollama/vLLM compatible OpenAI. Le modèle est publié sous Apache-2.0. Qwen-Agent (Apache-2.0) est une option de framework pour les futurs outils/RAG, mais ne doit pas être ajouté avant d'avoir défini la liste blanche d'actions et la sécurité multi-tenant. L'inférence auto-hébergée ne supprime pas les coûts de calcul, de GPU, d'hébergement et d'exploitation.

Le code PACTORA prend désormais en charge un endpoint HTTPS auto-hébergé sans clé API ; une clé reste facultative si le proxy privé en exige une. Le navigateur ne reçoit jamais les variables serveur.

## Décision de marque et domaine

**Ne pas acheter un domaine Pactora supplémentaire sur la seule base de cette veille.** Les domaines et marques déjà visibles couvrent plusieurs extensions et activités adjacentes. Le prochain travail de naming doit produire 3 à 5 noms inventés, distinctifs, faciles à prononcer en français et en anglais, puis vérifier pour chacun :
- disponibilité exacte des domaines prioritaires (.com, .app, .io et ccTLD pertinents) chez un registrar ;
- marques identiques et similaires dans les classes pertinentes ;
- sociétés, applications mobiles, dépôts logiciels et réseaux sociaux ;
- prononciation, orthographe, signification et potentiel SEO international.

Ne pas confondre un domaine techniquement disponible avec un nom juridiquement exploitable.

## Sources publiques consultées

- https://pactora.fr/
- https://www.pactora.app/
- https://pactoratech.com/
- https://www.pactora.uk/
- https://pactora.ca/
- https://pactorasign.com/
- https://play.google.com/store/apps/details?id=com.pactora.sooubh
- https://github.com/joinpactora/pactora-app
- https://huggingface.co/Qwen/Qwen3.5-35B-A3B
- https://ollama.com/library/qwen3.5
- https://github.com/QwenLM/Qwen-Agent
