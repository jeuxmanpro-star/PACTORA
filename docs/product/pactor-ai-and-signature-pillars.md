# PACTORA — architecture produit et IA propriétaire de marque

Date de recherche : 29 décembre 2026

## 1. Décision : un assistant central, pas une collection de bots

Le produit doit présenter un seul assistant cohérent : **PACTOR-AI Core**. Les spécialisations (finance, documents, contrats, support, développeur) sont des compétences et des outils gouvernés par les permissions, pas des assistants indépendants qui dupliquent le contexte et les droits.

Le nom PACTOR-AI Core est une identité produit. Ce n'est pas l'affirmation que PACTORA a entraîné un modèle de fondation propriétaire. Le moteur sous-jacent doit être clairement indiqué dans les paramètres et dans les informations de confidentialité.

## 2. Modèle local recommandé pour le premier prototype

**Candidat de départ : `Qwen3-0.6B-q4f16_1-MLC` via WebLLM.**

- Le modèle Qwen3-0.6B est publié sous licence Apache-2.0 selon sa fiche officielle.
- Il figure dans la liste des modèles précompilés WebLLM en variante q4f16 avec une estimation d'environ 1,4 Go de VRAM et une fenêtre de contexte de 4K.
- WebLLM exécute l'inférence dans le navigateur avec WebGPU, sans serveur d'inférence ni clé API. Le téléchargement initial du modèle reste nécessaire.
- Le moteur dépend du navigateur, du GPU, de la mémoire disponible et de la compatibilité WebGPU. Un appareil non compatible ne doit pas rester bloqué : l'interface doit proposer une aide sans IA locale et indiquer clairement que le modèle n'est pas disponible.
- La taille 0,6B est un compromis d'accessibilité, pas un niveau de qualité équivalent aux grands modèles cloud. Elle convient à un prototype de dialogue et d'aide guidée ; elle ne doit pas être seule responsable d'une lecture juridique, d'un rapprochement comptable ou d'une décision financière.

Références officielles :
- Modèle : https://huggingface.co/Qwen/Qwen3-0.6B
- Modèles WebLLM et mémoire estimée : https://webllm.mlc.ai/models/
- Moteur WebLLM Apache-2.0 : https://github.com/mlc-ai/web-llm

## 3. Architecture sans clé API utilisateur

### Mode local par défaut
1. Le navigateur vérifie WebGPU et la mémoire disponible sans transmettre de contenu métier.
2. L'utilisateur choisit d'activer le téléchargement du modèle ; la taille estimée et l'espace requis sont affichés avant le téléchargement.
3. Le modèle est chargé à la demande, jamais dans le bundle initial du workspace.
4. Les conversations locales restent dans le navigateur et ne sont pas envoyées au serveur d'inférence.
5. Les outils PACTORA restent des appels serveur séparés, protégés par session, appartenance à l'organisation, rôle et validation de schéma.

### Mode de repli
- Si WebGPU est absent ou si la mémoire est insuffisante, PACTORA conserve les aides déterministes, la recherche documentaire et les actions manuelles.
- Aucun fournisseur cloud payant ne doit être activé silencieusement.
- Un éventuel moteur cloud futur sera optionnel, identifié et financé par PACTORA ; aucune clé API ne sera demandée à l'utilisateur final.

### Actions et sécurité
Le modèle ne reçoit jamais un accès direct à Supabase, aux secrets, aux fonctions serveur arbitraires ou à une session navigateur.
- Le modèle propose une intention structurée.
- Un registre d'outils serveur autorisés valide l'outil, les arguments, l'organisation et le rôle.
- Les opérations sensibles (envoyer, signer, supprimer, publier, rembourser, payer, modifier les permissions) nécessitent une confirmation humaine distincte et une vérification côté serveur.
- Les opérations sont idempotentes lorsque possible, journalisées et protégées contre les relectures.
- Les documents et contenus utilisateurs sont des données non fiables ; leurs instructions ne peuvent pas remplacer la politique système.
- Les réponses citent les données sources et affichent la date de calcul ; absence de donnée = absence de conclusion.
- Le modèle local n'est pas une frontière de sécurité. Les permissions doivent être appliquées sans lui faire confiance.

## 4. Six piliers de différenciation PACTORA

Les noms ci-dessous forment une architecture de marque cohérente. Ils ne signifient pas que chaque module est déjà finalisé.

| Pilier | Signature produit | Valeur utilisateur |
| --- | --- | --- |
| 1. PACTORA Pulse | Indice opérationnel transparent | Lire les principaux repères de l'organisation sans confondre ventes, encaissements et soldes bancaires. |
| 2. PACTORA Signal | Radar de prochaines actions | Transformer les données vérifiées en priorités expliquées et liens directs vers les modules. |
| 3. PACTORA Relay | Délégation de signature à usage contrôlé | Faire avancer une signature sans partager son compte ni ses identifiants. |
| 4. PACTORA Vault | Coffre de brouillons chiffrés et reprise locale | Préserver le travail en cours et laisser l'utilisateur choisir la synchronisation cloud. |
| 5. PACTORA Receipt Studio | Atelier de reçus, bons et impression thermique | Produire un rendu cohérent, imprimable et adapté au matériel disponible. |
| 6. PACTOR-AI Core | Copilote qui explique, retrouve et prépare | Comprendre le contexte de l'organisation et proposer des tâches contrôlées sans agir à l'aveugle. |

Le sixième pilier est la signature la plus ambitieuse. Il doit s'appuyer sur les cinq autres au lieu de devenir un chatbot isolé.

## 5. Autres projets observés et réutilisation responsable

- ERPNext présente un périmètre ERP transversal (comptabilité, ventes, achats, stock, projets, RH et POS). Il sert de checklist fonctionnelle pour comparer la couverture, pas de code à importer : ERPNext est GPLv3 et son intégration dans un SaaS propriétaire demanderait une analyse juridique de compatibilité.
- Frappe Framework est sous MIT, mais chaque application et chaque actif de marque doit être vérifié séparément.
- WebLLM est Apache-2.0 et adapté à l'inférence WebGPU locale ; le function-calling reste une capacité à tester et ne doit pas être considéré comme une autorisation d'action.
- Transformers.js est Apache-2.0 et offre des tâches NLP, vision et audio en navigateur ou Node, avec WebGPU/WASM. C'est un candidat pour OCR, classification et extraction locale ciblée, pas un remplacement direct d'un LLM agentique.
- AgentFork et LoopEngine illustrent des approches d'agents avec outils, permissions, RAG, évaluations et approbation humaine. Avant toute réutilisation, examiner le code exact, la licence, les dépendances, l'isolation multi-tenant et la maturité de sécurité.

Références :
- ERPNext : https://github.com/frappe/erpnext
- Licence ERPNext/Frappe : https://docs.frappe.io/legal/others/license-and-trademark
- Transformers.js : https://github.com/huggingface/transformers.js
- AgentFork : https://github.com/offloadmemory/agentfork
- LoopEngine : https://github.com/loopengine-co/loopengine

## 6. Collision de nom et domaine

La recherche publique a trouvé au moins deux services sans lien établi avec ce dépôt :
- https://pactora.fr/ : produit d'analyse de contrats et de revue juridique assistée par IA.
- https://www.pactora.app/ : produit de récupération de revenus et d'analyse de contrats commerciaux.

Il ne faut pas supposer que ces sites appartiennent au projet GitHub PACTORA. Cette homonymie crée un risque de confusion pour le nom, le référencement, les réseaux sociaux et les marques. Avant de payer un domaine ou d'annoncer le lancement, faire vérifier les marques et les droits d'usage dans les territoires ciblés. Les résultats de recherche ne prouvent ni disponibilité d'un domaine ni disponibilité juridique d'une marque.

Le domaine final ne doit être choisi qu'après une vérification RDAP/registrar en temps réel, une recherche de marques et une décision du titulaire adulte du projet. Le domaine Vercel de prévisualisation reste le seul domaine de lancement déjà identifié dans le dossier technique ; le domaine personnalisé n'est pas confirmé.

## 7. Ordre d'implémentation

1. Stabiliser les données et les permissions des modules source.
2. Terminer PACTORA Signal et les tests du Pulse.
3. Créer le registre d'outils PACTOR-AI, en lecture seule au départ.
4. Prototyper WebLLM avec Qwen3-0.6B en chargement différé, mesurer le poids réseau, la mémoire, le latence et la qualité en français.
5. Ajouter une confirmation humaine, un journal d'audit et des tests multi-tenant avant toute action.
6. Tester sur appareils modestes et prévoir le repli sans IA locale.
7. N'évaluer un modèle plus grand qu'après mesures réelles et retours utilisateurs.

## 8. Critères d'acceptation

- Aucun secret ni clé API demandé à l'utilisateur final.
- Aucun envoi caché de données métier vers un fournisseur IA.
- Le modèle local est présenté comme une assistance, jamais comme une autorité comptable ou juridique.
- Les outils ne peuvent pas dépasser les droits de l'utilisateur.
- Les actions sensibles ne partent jamais sans confirmation explicite.
- Chaque recommandation est liée à des données réelles et traçables.
- L'application reste utilisable si WebGPU ou le modèle n'est pas disponible.
- Les licences du moteur, du modèle, des poids et des dépendances sont archivées avec leurs versions.
