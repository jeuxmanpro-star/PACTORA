# PACTOR-AI — architecture fournisseur auto-hébergé

Date : 29 décembre 2026

## Décision produit

PACTOR-AI reste un seul assistant métier officiel, avec un moteur interchangeable côté serveur. Le client final n'a jamais à créer de compte chez un fournisseur IA ni à saisir une clé API. PACTORA exploite un endpoint privé administré par la plateforme. Les organisations activent explicitement le traitement et peuvent le révoquer.

Le connecteur actuel utilise l'API compatible OpenAI `/v1/chat/completions`. L'URL et le modèle sont obligatoires côté serveur. La clé `PACTOR_AI_API_KEY` devient facultative : elle est envoyée uniquement si l'opérateur l'a configurée. Cela permet un endpoint Ollama/vLLM privé sans clé, sans exposer le serveur d'inférence au navigateur.

## Modèle de référence proposé

**Qwen3.5-35B-A3B** (identifiant de service Ollama : `qwen3.5:35b`) est le candidat de référence à évaluer pour PACTOR-AI Core :

- modèle publié sous Apache-2.0 sur Hugging Face ;
- modèle multimodal et orienté raisonnement/usage d'outils dans l'écosystème Qwen ;
- variante Ollama 35B listée autour de 22 Go selon le format/quantification ;
- Qwen-Agent est Apache-2.0 et fournit function calling, MCP, RAG et intégration avec des serveurs compatibles OpenAI.

Liens vérifiés :
- Modèle : https://huggingface.co/Qwen/Qwen3.5-35B-A3B
- Ollama : https://ollama.com/library/qwen3.5
- Qwen-Agent : https://github.com/QwenLM/Qwen-Agent

Ce nom est un candidat technique précis, pas une promesse de performance. Il faut mesurer la latence, la qualité en français/anglais, l'extraction de tableaux et les tool calls sur un jeu d'essai PACTORA avant de le déclarer modèle de production.

## Déploiement de l'inférence

Exemple de serveur privé Ollama :

```bash
ollama pull qwen3.5:35b
ollama serve
```

Pour PACTORA, exposer uniquement un proxy HTTPS privé/authentifié entre l'application et Ollama. Ne jamais publier le port Ollama directement sur Internet. Si le proxy utilise une authentification, configurer la clé côté serveur. Si le réseau privé assure déjà l'authentification, la clé peut rester vide.

Variables serveur :
- `PACTOR_AI_API_BASE_URL=https://<endpoint-prive>/v1`
- `PACTOR_AI_API_KEY=` (facultative)
- `PACTOR_AI_MODEL=qwen3.5:35b`

Un modèle open-weight ne signifie pas une inférence gratuite : le GPU/CPU, la mémoire, le stockage, l'électricité et l'exploitation ont un coût. Un modèle 35B quantifié reste trop lourd pour la plupart des hébergements web généralistes. Il faut prévoir un serveur d'inférence dédié et dimensionné, ou choisir une variante plus petite après benchmark.

## Sécurité et limites actuelles

- Les secrets restent dans l'environnement serveur et ne sont jamais renvoyés au navigateur.
- L'accès reste derrière l'authentification et l'appartenance active à l'organisation.
- Le consentement PACTOR-AI est explicite, versionné et réservé aux owners/admins.
- Quotas organisation/utilisateur et taille des messages sont contrôlés.
- Les données injectées dans le prompt sont un instantané borné sous RLS, sans contenu intégral de documents.
- La version actuelle est strictement en lecture seule : aucune facture, écriture, signature, suppression ou envoi n'est exécuté.
- Aucun fichier client n'est encore indexé pour la recherche documentaire dans cette livraison.

## Prochaines étapes nécessaires avant un agent qui agit

1. Pipeline d'ingestion documentaire isolé par organisation : extraction PDF/DOCX/XLSX, antivirus, limites de taille/pages, OCR contrôlé et empreintes.
2. Découpage avec références de page/feuille, index lexical + vectoriel, filtrage tenant avant recherche et tests anti-fuite inter-organisations.
3. Outils métiers à liste blanche avec schémas stricts, autorisation par rôle, aperçu des changements et confirmation explicite par l'utilisateur.
4. Idempotence, journal d'audit append-only, permissions minimales, limites de débit et arrêt d'urgence.
5. Évaluations reproductibles contre prompt injection dans les documents, hallucinations, citations de sources et précision des calculs.

## Licence d'automatisation

Ne pas embarquer n8n Community comme moteur SaaS où les clients configurent librement leurs workflows sans accord commercial : sa Sustainable Use License limite ce cas. Le cœur PACTORA doit garder son propre moteur d'actions autorisées, ou sélectionner un moteur avec licence réellement compatible SaaS.

Sources licence n8n :
- https://support.n8n.io/article/can-i-use-your-license-for-my-use-case
- https://github.com/n8n-io/n8n-docs/blob/main/docs/n8n-community-license/README.md
