# PACTORA — point de contrôle produit et mise en production

Date : 30 décembre 2026, 06:43 UTC  
Dépôt : `jeuxmanpro-star/PACTORA`  
Branche contrôlée : `main`  
HEAD observé : `a0935a1af96b627eed4e80a2ba21fba76a30762e`

## État synthétique

- Avancement de travail : **environ 67 % à titre provisoire**, repris du dernier suivi disponible. Ce chiffre n'est pas une nouvelle mesure exhaustive et ne permet pas d'annoncer 80 %.
- La base de code est étendue et modulaire : Next.js 15, React 19, TypeScript, Supabase/PostgreSQL, RLS et Storage privé.
- Le workspace dispose déjà d'un système visuel cohérent (violet/indigo/bleu), de thèmes clair/sombre, d'une navigation regroupée et recherchable, d'adaptations mobiles, de focus clavier, de préférences de mouvement réduit et de styles pour les modes de contraste forcé.
- Le dernier commit ajoute des tests de contrat sur les compteurs de navigation, les groupes ouverts, le thème sombre, le mouvement réduit et les couleurs forcées.
- **La CI du HEAD courant n'est pas verte à ce point de contrôle** : le run GitHub #7363 est en attente et ne fournit encore aucun job exécuté. Les validations de commits antérieurs ne valent pas validation de ce SHA.

## Périmètre fonctionnel déjà présent

Le dépôt comprend les domaines workspace/identité, CRM, devis et factures, paiements, comptabilité, trésorerie, achats, fournisseurs, contrats, coffre documentaire, signatures, tâches, notifications, automatisations, analytics, espace personnel, studios PDF/documents et fonctions de brouillons locaux chiffrés.

La présence d'un module ne signifie pas que chaque scénario, rôle, intégration externe ou cas de concurrence est validé. Les tests de bout en bout multi-organisations et les recettes métiers restent nécessaires.

## PACTOR-AI — décision d'architecture

Un seul assistant officiel est retenu : **PACTOR-AI Core**. Il doit être un assistant métier intégré, avec un fournisseur interchangeable côté serveur ; les clients finaux n'ont pas à créer de compte chez un fournisseur IA ni à saisir une clé API.

### Déjà implémenté

- Connexion à un endpoint compatible OpenAI `/v1/chat/completions`.
- Clé API facultative pour un serveur privé auto-hébergé ; URL et identifiant du modèle restent côté serveur.
- Authentification, appartenance active à l'organisation, consentement explicite owner/admin, quotas et limites de taille.
- Instantané borné des données métier sous RLS.
- Analyse d'un document explicitement sélectionné (PDF, TXT, CSV, 10 Mo maximum), avec vérification de l'organisation, de la version, du chemin, de la taille et de l'empreinte lorsqu'elle existe.
- Historique client borné et filtré pour refuser les faux rôles system/tool.
- Le système traite le contenu documentaire comme non fiable et demande au modèle d'ignorer les instructions qui y figurent.

### Limite actuelle non négociable

PACTOR-AI est **en lecture seule**. Il n'émet pas de facture, ne modifie pas de données, ne signe pas, ne paie pas et n'envoie pas de message. Il n'existe pas encore d'index documentaire persistant multi-fichiers ni d'agent d'actions métier.

### Modèle open-weight de référence

Le modèle choisi pour le benchmark est **Qwen4-35B-A3B**, servi par Ollama sous `qwen4:35b-a3b`. Le dépôt Ollama indique environ 37 Go pour cette variante. Le modèle est sous Apache-2.0 et prend en charge texte/image ; le contexte natif annoncé est d'un million de tokens. Cela ne rend pas l'inférence gratuite : il faut un serveur GPU, du stockage, de la mémoire, de l'électricité et de l'exploitation. Ne pas tenter de faire tourner ce modèle dans le runtime Next.js/Vercel.

Références :
- https://huggingface.co/Qwen/Qwen4-35B-A3B
- https://ollama.com/library/qwen4:35b-a3b
- https://github.com/QwenLM/Qwen-Agent
- https://docs.vllm.ai/en/latest/features/tool_calling/

### Étapes sûres avant l'agent qui agit

1. Ajouter un registre limité d'outils métier, chacun avec schéma strict, périmètre organisationnel et autorisation par rôle côté serveur.
2. Séparer les outils de lecture, de préparation et d'exécution.
3. Présenter un aperçu des changements ; exiger une confirmation humaine pour toute mutation, signature, envoi ou opération financière.
4. Appliquer idempotence, journal d'audit append-only, quotas, délais, limites de concurrence et mécanisme d'arrêt.
5. Tester l'injection indirecte via documents, les fuites entre organisations, les hallucinations et les tentatives d'action hors périmètre.

Ne jamais donner au modèle une clé service-role, un accès SQL arbitraire, un shell ou un accès direct au stockage. L'OWASP classe l'autonomie excessive comme un risque d'agent : https://genai.owasp.org/llmrisk/llm062025-excessive-agency/

## État Supabase constaté

- Projet nommé `pactora-dev` : `iuwnpzmosyoeixdtlbae`, région `eu-west-1`, état `ACTIVE_HEALTHY`.
- Aucun projet explicitement nommé PACTORA production n'a été identifié dans la liste des projets consultée. Le projet `KRONOSE` est distinct et ne doit pas être pris pour la production PACTORA.
- Le contrôle Supabase a remonté :
  - 27 fonctions `SECURITY DEFINER` exécutables par `anon` ;
  - 158 fonctions `SECURITY DEFINER` exécutables par `authenticated` ;
  - protection contre les mots de passe compromis désactivée.
- Ces alertes exigent une revue fonction par fonction : plusieurs RPC publiques à jeton peuvent être intentionnelles, mais chaque fonction doit avoir un contrôle interne strict, un minimum de privilèges et des tests négatifs. **Ne pas révoquer globalement les droits** : cela pourrait casser les formulaires, signatures et portails publics.
- Activer la protection des mots de passe compromis dans la configuration Auth du projet de production avant ouverture publique, puis refaire les contrôles.

Documentation Supabase : https://supabase.com/docs/guides/auth/password-security et https://supabase.com/docs/guides/database/database-linter

## Déploiement et domaine

- Le dépôt contient un garde-fou de build de production qui exige une URL HTTPS personnalisée, un projet Supabase distinct de `pactora-dev` et les secrets opérationnels côté serveur.
- Variables de production documentées : `NEXT_PUBLIC_APP_URL`, URL et clé publique Supabase, `SUPABASE_SERVICE_ROLE_KEY` (serveur seulement), `CRON_SECRET`, `WEBHOOK_ENCRYPTION_KEY`, et secrets PI-SPI si cette intégration est activée.
- L'authentification Supabase doit avoir la même URL de site et les redirect URLs HTTPS.
- L'envoi transactionnel de courriels doit être configuré avec un expéditeur vérifié et SPF/DKIM (DMARC recommandé). Les invitations de signature ne disposent pas encore d'un fournisseur d'envoi applicatif configuré.
- Aucun achat de domaine ni changement DNS n'est effectué dans ce point de contrôle. La disponibilité observée antérieurement de `pactora.net` n'est pas une réservation et doit être revérifiée au moment de l'achat.
- Le déploiement Vercel du HEAD courant n'est pas confirmé ici.

## Prochaines phases de livraison

### P0 — Fiabilité et sécurité
- Obtenir une CI complète verte sur un SHA stable.
- Auditer les RPC SECURITY DEFINER et leurs grants ; tester chaque fonction publique avec rôles anon/authenticated et deux organisations.
- Activer les contrôles Auth renforcés et traiter les alertes Supabase.
- Rejouer les migrations et les scénarios PostgreSQL/Supabase sur une base jetable.

### P1 — Parcours métier et interface
- Recette E2E complète des ventes, encaissements, dépenses, comptabilité, achats, documents et signatures.
- Tester owner/admin/manager/member et l'isolation de deux organisations.
- Recette responsive, clavier, lecteur d'écran, thème clair/sombre et navigateurs.
- Contrôler Core Web Vitals et chargement différé des éditeurs lourds.

### P2 — PACTOR-AI et intégrations
- Benchmark Qwen4 sur les tâches PACTORA en français et anglais ; vérifier la latence et la consommation sur matériel réel.
- Mettre en place l'indexation documentaire tenant-scoped et la recherche avec références de pages.
- Implémenter le registre d'actions en lecture seule d'abord, puis les actions préparées avec approbation humaine.
- Configurer le fournisseur transactionnel, paiements et intégrations fiscales uniquement après tests et validation de leurs contrats.

### P3 — Exploitation et lancement
- Créer/isoler le projet Supabase de production ; ne pas transformer `pactora-dev` en production.
- Déployer le SHA validé sur Vercel, vérifier l'alias de production et les protections d'accès.
- Ajouter le domaine acheté, configurer DNS/TLS, URL Supabase Auth et redirections.
- Mettre en place surveillance, alertes, sauvegardes et exercice de restauration.
- Effectuer les revues juridiques, fiscales et comptables locales avant commercialisation.

## Critère de lancement

PACTORA ne sera déclaré prêt à commercialiser qu'après CI verte sur le SHA déployé, recette staging multi-tenant, revue de sécurité, tests de sauvegarde/restauration, vérification des intégrations réelles et validation juridique/fiscale. Une interface visible ou un build réussi seuls ne suffisent pas.
