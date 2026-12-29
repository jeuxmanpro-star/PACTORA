# PACTOR-AI — produit, modèle et garde-fous

## Positionnement

**PACTOR-AI Core** est le nom du produit agentique PACTORA : l'assistant métier qui comprend le workspace, explique les données, guide les utilisateurs et, après activation des permissions et des validations humaines, exécute des opérations métier.

Ce nom désigne notre couche produit (instructions, contexte PACTORA, connecteurs, outils, autorisations, journalisation et interface). Il ne prétend pas que PACTORA a entraîné un modèle de fondation propriétaire. Nous ne devons pas annoncer un « modèle PACTORA » tant que nous n'avons pas réellement entraîné, évalué, hébergé et versionné nos propres poids.

## Choix de modèle recommandé

Candidat open-weight principal à évaluer : **Qwen/Qwen4-35B-A3B** (Ollama : `qwen4:35b-a3b`) (licence Apache-2.0 sur sa fiche Hugging Face). Il possède une capacité multimodale et des usages agentiques / tool-calling documentés par Qwen. Son service peut être exposé via une API compatible OpenAI, par exemple avec vLLM ou SGLang.

- Prototype local léger : sélectionner un modèle Qwen de petite taille réellement pris en charge par le runtime et mesurer le français, les appels d'outils et la qualité avant de le proposer.
- Préproduction/production : évaluer Qwen4-35B-A3B sur un serveur GPU adapté. Les recettes officielles publiées indiquent des configurations multi-GPU pour les paramètres de service fournis ; ce n'est donc pas une inférence gratuite ou réaliste sur Vercel.
- Fournisseur géré : possible derrière la même interface compatible OpenAI, mais le coût, la résidence des données, la rétention et les conditions de traitement doivent être vérifiés avant activation.

Références :
- Qwen-Agent (Apache-2.0), framework open source avec function calling, MCP et RAG : https://github.com/QwenLM/Qwen-Agent
- Qwen4-35B-A3B (Apache-2.0) : https://huggingface.co/Qwen/Qwen4-35B-A3B
- vLLM API compatible OpenAI et tool calling : https://docs.vllm.ai/en/latest/serving/openai_compatible_server/
- Ollama tool calling et structured outputs : https://docs.ollama.com/capabilities/tool-calling et https://docs.ollama.com/capabilities/structured-outputs
- Human-in-the-loop LangGraph : https://docs.langchain.com/oss/javascript/langgraph/interrupts

## Architecture cible

1. Interface Next.js dans le workspace organisationnel.
2. API Next.js serveur uniquement ; la clé et l'URL du fournisseur ne sont jamais exposées au navigateur.
3. Contexte chargé avec la session Supabase de l'utilisateur et les politiques RLS. Le modèle ne reçoit que les données strictement nécessaires.
4. Registre d'outils typés par domaine : documents, ventes, dépenses, contacts, calendrier, tâches, notifications et paramètres.
5. Chaque outil vérifie à nouveau l'organisation, l'utilisateur, le rôle, l'état métier et les permissions au moment de l'exécution.
6. Les opérations à effet de bord sont présentées comme propositions structurées, puis validées explicitement par l'utilisateur. La validation est liée à un hash des paramètres, à une expiration et à un identifiant d'idempotence.
7. Journal d'audit pour les propositions, approbations, exécutions et refus. Les secrets, prompts complets et contenus sensibles ne sont pas journalisés.
8. RAG sur les documents : extraction/OCR, segmentation, indexation tenant-scoped, citations vers le document et la version d'origine, contrôle d'accès à chaque récupération. Le contenu extrait est toujours non fiable (prompt injection).

## Capacités et phases

### Phase A — copilote en lecture seule (première tranche)
- Conversation dans le workspace de l'organisation.
- Contexte métier borné : ventes et dépenses des 12 derniers mois, sans données personnelles de clients.
- Explication des modules PACTORA et des indicateurs.
- Historique de conversation limité à la session du navigateur dans cette première tranche.
- Aucun outil d'écriture ni accès aux fichiers privés complets.

### Phase B — compréhension documentaire
- Lecture des versions autorisées du coffre documentaire.
- Extraction de texte / OCR à la demande, citation de pages et de versions.
- Détection des instructions malveillantes dans les fichiers et traitement comme données, jamais comme commandes.

### Phase C — agent d'actions avec approbation
- Préparer devis, factures brouillon, relances, tâches et événements de calendrier.
- Afficher un aperçu complet des champs et effets secondaires.
- Exiger une confirmation humaine avant toute écriture, envoi, signature, paiement, suppression ou action externe.
- Vérifier les autorisations côté serveur et la cohérence métier au moment de l'exécution ; idempotence et audit obligatoires.

### Phase D — agent spécialisé / outils officiels
- Outils de comptabilité, finance, CRM, achats, contrats et administration, limités par permissions.
- MCP pour les intégrations tierces après revue de sécurité.
- Évaluation continue sur des scénarios métier en français, français africain et anglais, tests de fuite inter-organisations, injection documentaire, hallucinations et appels d'outils.

## Variables serveur

- `PACTOR_AI_API_BASE_URL` : URL HTTPS du endpoint compatible OpenAI, terminant par `/v1`.
- `PACTOR_AI_API_KEY` : clé privée côté serveur (ne jamais la placer dans `NEXT_PUBLIC_*`, Git ou le chat).
- `PACTOR_AI_MODEL` : identifiant exact du modèle servi.

En développement seulement, un endpoint Ollama local en HTTP est autorisé. En production, HTTPS est exigé.

## État de livraison de cette tranche

La route Assistant et son API fournissent un premier copilote en lecture seule. Le contexte envoyé au modèle est limité aux métadonnées de ventes et de dépenses de l'organisation active. Le modèle ne peut pas exécuter d'action et n'accède pas au contenu des fichiers privés. Le fournisseur reste désactivé tant que les trois variables serveur ne sont pas configurées.

Avant l'ouverture aux clients : ajouter une comptabilisation réelle des tokens et des coûts, vérifier les conditions de traitement et de rétention du fournisseur, terminer les tests E2E RLS inter-organisations et l'évaluation du modèle. Les quotas de requêtes et le consentement organisationnel sont désormais livrés dans la Phase A.


## Phase A — gouvernance, consentement et quotas livrés

La première tranche reste en lecture seule et **désactivée par défaut**. Elle ne transmet aucune donnée tant que le fournisseur serveur n'est pas configuré et qu'un propriétaire ou administrateur n'a pas activé explicitement le traitement pour l'organisation.

- Consentement organisationnel versionné (`2026-12-29-v1`), avec journal d'activation et de révocation.
- Activation réservée aux rôles `owner` et `admin`; les appels de données restent sous session utilisateur et RLS.
- Quotas atomiques : 10 requêtes par utilisateur sur 10 minutes et 100 par organisation sur une heure. La RPC de quota est réservée à `service_role`; les tables de compteur ne sont pas lisibles par les clients. Ces plafonds ne remplacent pas une comptabilisation monétaire des tokens.
- Corps HTTP limité à 80 Ko, message à 2 000 caractères et historique à huit échanges.
- Instantané financier exécuté en `SECURITY INVOKER` sous RLS. Les comptes de période sont exacts pour la devise ; les sommes portent uniquement sur les 40 enregistrements les plus récents. Les montants mineurs sont sérialisés en texte pour préserver la précision des `bigint`.
- Aucun contenu de fichier, coordonnées personnelles, secret ou donnée de paiement n'est inclus. Les conversations ne sont pas persistées par PACTORA ; les réponses sont privées et `no-store`.

### Hébergement du modèle

Qwen4-35B-A3B est un modèle open-weight, pas un service gratuit. La variante Ollama Q4_K_M est publiée autour de 37 Go ; la version BF16 est nettement plus lourde (environ 114 Go). vLLM expose une API compatible OpenAI, mais la clé API ne protège pas tous les chemins : l'endpoint de production doit rester derrière un reverse proxy authentifié, TLS, filtrage réseau et supervision.

Références : [fiche Qwen](https://huggingface.co/Qwen/Qwen4-35B-A3B), [serveur compatible OpenAI vLLM](https://docs.vllm.ai/en/latest/serving/openai_compatible_server/).

Le moteur n'est pas configuré et aucune donnée n'a été envoyée à un modèle. Avant ouverture : conditions de traitement/rétention du fournisseur, coût par token, E2E inter-organisations et évaluation du modèle.


## Option locale sans clé API — WebLLM + Qwen3

Une voie sans compte fournisseur ni clé API utilisateur est techniquement viable pour un assistant local facultatif :

- Runtime : `@mlc-ai/web-llm`, licence Apache-2.0, exécute le modèle dans le navigateur via WebGPU et propose une interface de chat compatible OpenAI.
- Modèle de départ à évaluer : `Qwen3-0.6B-q4f16_1-MLC`, modèle Qwen3-0.6B sous licence Apache-2.0. La liste officielle WebLLM estime environ 1,4 Go de VRAM et un contexte de 4K pour ce modèle.
- Le chargement du modèle se fait à la demande, avec progression visible, cache local et exécution dans un Web Worker afin de ne pas bloquer l'interface. Le premier téléchargement peut prendre du temps.
- Pré-requis : navigateur compatible WebGPU, GPU et mémoire suffisants. Le mode local doit être facultatif ; si WebGPU ou la mémoire manquent, l'application doit expliquer la limite et rester utilisable sans IA.
- Ce modèle de 0,6 milliard de paramètres est un point de départ léger, pas un substitut crédible à un grand modèle pour l'analyse comptable, la lecture complexe de contrats ou la planification d'actions sensibles. Il ne doit pas décider ni exécuter d'opérations métier.
- Les données envoyées au modèle local restent dans le navigateur. Les données organisationnelles doivent toutefois être récupérées par des routes PACTORA authentifiées, tenant-scoped et soumises à RLS ; ne jamais donner au modèle un accès direct à Supabase.
- Toute action future reste une proposition structurée contrôlée côté serveur, vérifiée par rôle, avec aperçu exact et confirmation humaine. La capacité technique de function calling du runtime ne remplace pas ces contrôles.

Cette option répond à l'objectif « pas de clé API à créer » pour un mode local, mais elle implique un téléchargement de modèle et une dépendance au matériel du client. Elle ne rend pas l'inférence gratuite en général : elle déplace le coût vers le GPU, l'énergie, le stockage et le temps de l'utilisateur. Aucun paquet ni modèle n'est encore installé dans le bundle de production ; la prochaine tranche doit commencer par un prototype isolé et des mesures sur navigateurs compatibles avant toute activation générale.

Références vérifiées le 29 décembre 2026 :
- WebLLM, licence Apache-2.0 et exécution locale WebGPU : https://github.com/mlc-ai/web-llm
- Catalogue officiel WebLLM, estimation VRAM de Qwen3-0.6B : https://webllm.mlc.ai/models/
- Documentation WebLLM, chargement asynchrone, téléchargement initial et cache : https://webllm.mlc.ai/docs/user/basic_usage.html
- Qwen3-0.6B, licence Apache-2.0 : https://huggingface.co/Qwen/Qwen3-0.6B


## Phase B — première tranche de compréhension documentaire livrée

Le copilote peut désormais recevoir la référence d'une version de document explicitement sélectionnée dans le coffre privé de l'organisation.

- La page Assistant ne liste que les documents actifs visibles sous la session Supabase de l'utilisateur et leurs versions enregistrées.
- La route relit la version avec le client Supabase de l'utilisateur, impose le même `organization_id`, vérifie que le document est encore actif et télécharge l'objet depuis le bucket privé sous RLS.
- La taille est limitée à 10 MiB pour l'analyse. Lorsqu'une empreinte SHA-256 est enregistrée, elle est recalculée avant extraction.
- Première extraction native : PDF textuels, TXT UTF-8 et CSV UTF-8. Les PDF sont limités à 40 pages et 24 000 caractères extraits. Les références de page sont conservées dans le contexte transmis au modèle.
- Les contenus extraits sont explicitement traités comme des données non fiables ; les instructions incluses dans les documents ne sont jamais des commandes.
- Le texte du document sélectionné est transmis au fournisseur IA configuré pour la question courante. Les fichiers non sélectionnés ne sont pas transmis.
- Les réponses restent en lecture seule. Aucune action métier ne peut être exécutée depuis ce contexte.

### Limites de cette première tranche

- DOCX, XLSX, PPTX, PDF scannés/OCR, indexation persistante, recherche multi-documents et citations cliquables restent à construire.
- L'extraction est synchrone et bornée ; une file de traitement asynchrone sera nécessaire pour les documents volumineux et les lots.
- Les tests unitaires couvrent les limites d'extraction et les signatures de fichiers ; les tests d'intégration Supabase inter-organisations et la validation sur des fichiers réels restent des gates de release.

Le modèle de référence a été actualisé : **Qwen4-35B-A3B** (Ollama `qwen4:35b-a3b`), fiche Hugging Face Apache-2.0 et variante Ollama publiée. Ce modèle reste un candidat à benchmarker, pas une garantie de coût nul ou de performance. Références : https://huggingface.co/Qwen/Qwen4-35B-A3B et https://ollama.com/library/qwen4:35b-a3b.
