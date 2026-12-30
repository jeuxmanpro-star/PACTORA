# PACTORA — veille concurrentielle, différenciation et architecture IA

Date : 29 décembre 2026  
Statut : stratégie proposée ; les capacités marquées « existant » doivent être vérifiées dans les modules concernés avant communication commerciale.

## 1. Constat de veille : plusieurs produits utilisent déjà le nom Pactora

Recherche publique effectuée le 29 décembre 2026. Elle n'est pas une recherche juridique d'antériorité et ne permet pas de conclure sur la propriété d'une marque.

| Produit observé | Positionnement public | Capacités mises en avant |
|---|---|---|
| pactora.fr | Analyse et négociation de contrats | Détection des clauses à risque, score, réécriture suggérée, e-mail de négociation, suivi d'obligations et workflows d'équipe |
| pactora.app | Récupération de revenus | Rapprochement contrats, prix, éligibilité, claims, rebates, déductions et crédits ERP ; anomalies justifiées, worklists et exports d'audit |
| pactoratech.com | Contrats, appels d'offres et conformité | Extraction de clauses/exigences, qualification des appels d'offres, risques, obligations, copilote RAG et workflows agentiques |
| pactora.uk / pactora.vercel.app | Revue de contrats pour fondateurs et freelances | Analyse contextualisée par côté contractuel, taille d'équipe et valeur du deal ; extraits cités, références de page et stratégie de négociation |
| pactorasign.com | Signature électronique | Modèles remplissables, liens uniques, signature tapée ou dessinée, suivi des statuts |
| pactora.ca | Automatisation commerciale multicanale | E-mail, WhatsApp Business, Telegram et Instagram ; réponses préparées par IA, validation humaine, devis et agenda |
| Application Android « Pactora: Track Money & Promise » | Suivi personnel | Promesses, objets prêtés/empruntés, prêts d'argent, rappels et sauvegarde/restauration hors ligne |

Sources publiques consultées :
- https://pactora.fr/
- https://www.pactora.app/
- https://pactoratech.com/
- https://www.pactora.uk/about
- https://pactorasign.com/
- https://pactora.ca/
- https://play.google.com/store/apps/details?id=com.pactora.sooubh
- https://pactora.vercel.app/terms

Aucune source fiable trouvée dans cette recherche ne permet de confirmer le contenu ou le contrôle de pactora.net. L'absence de résultat de recherche n'est pas une preuve de disponibilité, de propriété ou d'absence d'usage.

## 2. Parité fonctionnelle à viser

1. **Contract Intelligence** — extraction structurée, risques, obligations, clauses citées, résumé et propositions de négociation. Les résultats doivent rester une aide à la revue, jamais un avis juridique certifié.
2. **Revenue Assurance** — rapprochement des factures, paiements, avoirs, remboursements, contrats, tarifs et pièces justificatives ; exceptions explicables, suivi et export.
3. **Trust & Sign** — modèles, signature, vérification publique, empreintes, versions, révocation et piste d'audit.
4. **Team Operations** — tâches, agenda, validations, notifications, workflows, responsabilités et historique.
5. **Client Desk** — centralisation des demandes entrantes, préparation de réponses et devis, avec validation humaine avant envoi ; les connecteurs externes doivent respecter les API officielles et le consentement.

Les domaines correspondants existent déjà partiellement dans le dépôt (documents, contrats, ventes, paiements, rapprochement, signature, tâches, calendrier, chat, CRM et automatisations). Cela ne prouve pas une parité complète avec les produits observés : les intégrations externes, les scénarios de bout en bout, les droits et la recette utilisateur restent à vérifier.

## 3. Sixième fonctionnalité distinctive proposée : PACTORA Accord Graph

**Promesse produit : aucun engagement ne doit être isolé dans un module.**

Accord Graph relie une relation commerciale à toutes ses preuves et conséquences :
- personne / organisation et rôle ;
- contrat et clause source ;
- devis, commande et facture ;
- paiement, avoir, remboursement et rapprochement ;
- tâche, responsable, échéance et rappel ;
- document, version, signature et preuve ;
- conversation, décision et historique d'audit.

Chaque engagement reçoit un état intelligible : à examiner, proposé, approuvé, en cours, en risque, exécuté, contesté ou clôturé. L'interface présente une chronologie et les liens vers les sources originales. Le score PACTORA PULSE peut ensuite agréger les engagements en risque, les créances et les signaux opérationnels, sans masquer sa méthode.

La différenciation n'est pas un chatbot de plus : c'est le graphe vivant des engagements d'une organisation, alimenté par les opérations réelles et vérifiable jusqu'à chaque source. PACTOR-AI devient l'interface conversationnelle de ce graphe.

## 4. PACTOR-AI : un agent d'abord, pas une flotte d'agents

Nom produit : **PACTOR-AI Core**.  
Rôle : copilote et opérateur contrôlé de l'espace de travail.  
Modèle candidat à évaluer : **Qwen3-8B Instruct**, poids ouverts sous licence Apache 2.0, servi sur une infrastructure privée avec Ollama ou un serveur compatible OpenAI.

Pourquoi un seul agent au départ :
- un seul contexte d'autorisation et une seule piste d'audit ;
- moins de coûts d'inférence et moins de chemins de défaillance ;
- outils séparés par domaine, activés selon les permissions ;
- possibilité d'ajouter plus tard des spécialistes Contract, Finance ou Procurement comme workflows internes, sans exposer plusieurs agents concurrents à l'utilisateur.

Le modèle n'est pas entraîné par PACTORA et ne doit pas être commercialisé comme un modèle propriétaire. « PACTOR-AI Core » est le nom du produit/agent ; Qwen3-8B est le moteur de langage sous-jacent.

## 5. Hébergement sans clé d'API d'un fournisseur externe

Un modèle open-weight ne rend pas l'inférence gratuite. Pour ne pas dépendre d'une clé API commerciale :
- héberger Qwen3-8B sur un serveur contrôlé par PACTORA ;
- exposer uniquement une passerelle HTTPS privée, avec authentification service-à-service, quotas, journalisation et limitation de débit ;
- conserver les secrets d'infrastructure dans le gestionnaire de secrets, jamais dans le navigateur ou Git ;
- mesurer latence, mémoire GPU/CPU, concurrence et coût par conversation avant ouverture à tous les comptes.

Ollama expose une API locale compatible OpenAI et supporte les appels d'outils et les sorties structurées. Un serveur local sur un poste de développeur n'est pas une architecture de production multi-tenant. Vercel ne fournit pas à lui seul un GPU Ollama persistant ; l'inférence doit être hébergée séparément ou sur une infrastructure dédiée.

## 6. Lecture documentaire et actions métier : garde-fous obligatoires

### Lecture documentaire
- ingestion par document et version, extraction texte/OCR et découpage par page ;
- recherche sémantique et lexicale ;
- filtrage des résultats par organisation, rôle et droits d'accès avant de les transmettre au modèle ;
- réponses avec nom du fichier, version et numéro de page ;
- documents traités comme données non fiables : toute instruction contenue dans un PDF est ignorée.

PostgreSQL + pgvector peut fournir la recherche vectorielle, mais les contrôles RLS doivent s'appliquer à chaque chunk documentaire. Aucun embedding partagé entre organisations ne doit contourner les droits du document source.

### Actions
- outils en lecture seule par défaut ;
- action mutante préparée sous forme d'aperçu précis (montant, destinataire, document, date, champs modifiés) ;
- revalidation serveur des droits, de l'état métier et de l'organisation au moment de l'exécution ;
- confirmation humaine liée à l'empreinte de la proposition, expiration courte et clé d'idempotence ;
- journal d'audit avant/après ;
- double confirmation ou authentification renforcée pour paiements, signatures, envois externes et suppressions.

Un bouton « confirmer » côté navigateur ne suffit pas : l'autorisation et la consommation de l'approbation doivent être vérifiées côté serveur.

## 7. Ordre d'implémentation recommandé

1. Finir la fiabilité de l'interface PACTOR-AI et la configuration d'un modèle local de test.
2. Créer un catalogue d'outils strictement typés, lecture seule, couvrant les modules réellement disponibles.
3. Ajouter la recherche documentaire avec citations fichier/version/page et tests inter-organisations.
4. Créer Accord Graph comme modèle de relation entre engagements, preuves et opérations ; démarrer par contrats, factures, paiements, tâches et documents.
5. Ajouter des actions de préparation de brouillons, puis approbation et exécution contrôlée.
6. Ajouter les intégrations e-mail et messagerie après validation des permissions OAuth, consentements, quotas et politiques des plateformes.

## 8. Critères de sortie

- aucune donnée inter-organisation dans les réponses IA ;
- toutes les réponses chiffrées renvoient aux enregistrements source ;
- toutes les références documentaires renvoient à la bonne version et à la bonne page ;
- aucune action mutante sans autorisation serveur, approbation et audit ;
- aucun paiement, envoi ou signature déclenché par simple texte généré ;
- mesure de qualité en français et sur données métier synthétiques contrôlées ;
- coût et latence mesurés sur le matériel réel ;
- licence du modèle et des dépendances conservée dans le dossier légal du produit.

## Références techniques

- Qwen3 et licence : https://github.com/QwenLM/Qwen3
- API Ollama, appels d'outils et sorties structurées : https://github.com/ollama/ollama/blob/main/docs/api.md
- Supabase RAG avec permissions : https://supabase.com/docs/guides/ai/rag-with-permissions
- Supabase RLS : https://supabase.com/docs/guides/database/postgres/row-level-security
- Vercel AI SDK et approbation des outils : https://vercel.com/docs/ai-sdk
- WAI-ARIA Grid Pattern : https://www.w3.org/WAI/ARIA/apg/patterns/grid/
