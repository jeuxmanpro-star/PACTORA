# PACTORA — point de contrôle produit et mise en production

Date : 30 décembre 2026, 13:45 UTC  
Dépôt : `jeuxmanpro-star/PACTORA`  
Branche contrôlée : `main`  
HEAD observé : `5301db1a0294251b1dc5a3dd8504e22b0fb147bd`

## État synthétique

- Avancement : **80 % non validé à ce stade**. Le chiffre de 67 % du suivi précédent était provisoire ; aucune matrice pondérée de recette couvrant les parcours métier, la sécurité, l'UX, les intégrations et la mise en production ne justifie encore 80 %.
- La base de code est étendue et modulaire : Next.js 15, React 19, TypeScript, Supabase/PostgreSQL, RLS et Storage privé.
- Le workspace dispose déjà d'un système visuel cohérent (violet/indigo/bleu), de thèmes clair/sombre, d'une navigation regroupée et recherchable, d'adaptations mobiles, de focus clavier, de préférences de mouvement réduit et de styles pour les modes de contraste forcé.
- Le dernier commit ajoute des tests de contrat sur les compteurs de navigation, les groupes ouverts, le thème sombre, le mouvement réduit et les couleurs forcées.
- **CI du HEAD courant : verte.** Le run GitHub Actions `52754450155` (#7524), déclenché par push sur `5301db1`, est terminé avec `success`. Le job unique a validé installation, audit des dépendances de production, migrations, tests d'intégration PostgreSQL/sécurité, TypeScript, ESLint, tests unitaires, build de production, smoke test Supabase Auth/RLS/Storage sur stack jetable et contrôles navigateur Playwright/Chromium. Cette validation concerne exactement le HEAD indiqué ci-dessus.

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
  - 160 fonctions `SECURITY DEFINER` exécutables par `authenticated` ;
  - protection contre les mots de passe compromis désactivée.
- Ces alertes exigent une revue fonction par fonction : plusieurs RPC publiques à jeton peuvent être intentionnelles, mais chaque fonction doit avoir un contrôle interne strict, un minimum de privilèges et des tests négatifs. **Ne pas révoquer globalement les droits** : cela pourrait casser les formulaires, signatures et portails publics.
- Le contrôle Supabase du 30 décembre à 13:40 UTC classe les vérifications sécurité, performance et santé comme `complete`, sans alerte critique ; les alertes de fonctions SECURITY DEFINER et de protection des mots de passe restent au niveau warning. La protection contre les mots de passe compromis est toujours désactivée sur `pactora-dev` et doit être activée avant l'ouverture publique, puis contrôlée à nouveau.

Documentation Supabase : https://supabase.com/docs/guides/auth/password-security et https://supabase.com/docs/guides/database/database-linter

## Déploiement et domaine

- Le dépôt contient un garde-fou de build de production qui exige une URL HTTPS personnalisée, un projet Supabase distinct de `pactora-dev` et les secrets opérationnels côté serveur.
- Variables de production documentées : `NEXT_PUBLIC_APP_URL`, URL et clé publique Supabase, `SUPABASE_SERVICE_ROLE_KEY` (serveur seulement), `CRON_SECRET`, `WEBHOOK_ENCRYPTION_KEY`, et secrets PI-SPI si cette intégration est activée.
- L'authentification Supabase doit avoir la même URL de site et les redirect URLs HTTPS.
- L'envoi transactionnel de courriels doit être configuré avec un expéditeur vérifié et SPF/DKIM (DMARC recommandé). Les invitations de signature ne disposent pas encore d'un fournisseur d'envoi applicatif configuré.
- Aucun achat de domaine ni changement DNS n'est effectué dans ce point de contrôle. La disponibilité observée antérieurement de `pactora.net` n'est pas une réservation et doit être revérifiée au moment de l'achat.
- Le déploiement Vercel de production reste bloqué par le garde-fou d'environnement : il manque une configuration de production isolée (Supabase distinct de `pactora-dev`, secrets serveur requis et origine HTTPS personnalisée). La CI verte ne signifie donc pas que l'application est publiée.

## Prochaines phases de livraison

### P0 — Fiabilité et sécurité
- [x] Obtenir une CI complète verte sur un SHA stable (`5301db1`, run `52754450155`).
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


---

## Addendum — 31 décembre 2026, 12:50 UTC

Branche contrôlée : `main`  
HEAD observé : `214f954a2a6ec0036fd59a6a17beae5a886671a2`

### Travaux intégrés depuis le point de contrôle du 30 décembre

Le compare GitHub entre `5301db1` et le HEAD ci-dessus compte 40 commits supplémentaires et 26 fichiers modifiés ou ajoutés. Les changements visibles sur `main` couvrent notamment :

- **UX / navigation** : navigation du workspace adaptée à la hauteur disponible, navigation clavier et recherche de modules plus tolérante aux accents et synonymes ; indicateur de navigation en attente sans désactiver le prefetch.
- **Tables métier** : défilement horizontal contenu dans les tableaux et comportement amélioré au zoom.
- **Formulaires** : retours de validation accessibles.
- **Tableau de bord** : dates et libellés commerciaux localisés, états de documents plus explicites.
- **Sécurité Supabase** : centralisation de la sélection de la clé admin, priorité à `SUPABASE_SECRET_KEY`, compatibilité temporaire avec `SUPABASE_SERVICE_ROLE_KEY`, rejet des valeurs vides et tests de frontière/préflight.
- **Retours utilisateurs** : lecture bornée des corps HTTP pour la soumission et le triage, validation des champs et tests associés.

Ces changements améliorent des surfaces réelles de l'application, mais ne remplacent pas une recette visuelle sur navigateurs et appareils réels.

### Correctif du 31 décembre

Commit `214f954a2a6ec0036fd59a6a17beae5a886671a2` : le garde-fou de déploiement acceptait uniquement les URL IA terminant par `/v1`, alors que la configuration DeepSeek documentée dans `.env.example` utilise `https://api.deepseek.com` à la racine et que le client PACTOR-AI accepte déjà cette forme. Le garde-fou accepte maintenant soit la racine fournisseur, soit `/v1`, tout en rejetant les chemins arbitraires. Deux tests couvrent le cas DeepSeek et le rejet d'un chemin incorrect. `.env.example` documente aussi la clé Supabase moderne en priorité.

### CI — état exact au moment de ce pointage

- Run `52967182087` sur un commit antérieur (`950de76`) : installation, audit npm, vérification des migrations, intégration PostgreSQL, TypeScript, ESLint et tests unitaires ont réussi ; build de production encore en cours au relevé. Les tests Supabase local et navigateur n'étaient pas encore exécutés.
- Run `52967725806` sur le HEAD `214f954a2a6ec0036fd59a6a17beae5a886671a2` : en attente au relevé.
- Plusieurs runs intermédiaires ont été annulés par les poussées rapprochées sur `main`. Ne pas les compter comme des échecs de tests ni comme des validations réussies.

### Pourcentage et sortie

Le pourcentage global reste **non certifié** : aucun calcul pondéré couvrant la recette métier, les permissions multi-tenant, la sécurité, l'UX, les intégrations et la mise en production n'a encore été exécuté. Le prochain jalon mesurable est une CI complète verte sur un SHA stable, suivie d'une recette staging multi-organisation. Le déploiement public reste bloqué tant qu'un Supabase de production distinct, un domaine HTTPS vérifié et les secrets opérationnels ne sont pas configurés.


---

## Addendum — 1er janvier 2027, reprise du déploiement

Branche : `main`  
Commit courant de cette reprise : `5a2546d4cf13447f754d78754b365ec4626ff729` (`fix(a11y): make workspace navigation keyboard scrollable`).

### Correctif de test et accessibilité

Le test de contrat `workspace-dashboard-contract.test.ts` exigeait que la région de navigation principale soit focalisable au clavier (`tabIndex={0}`). Le composant `workspace-navigation.tsx` avait le bon libellé ARIA et les styles de focus, mais pas l'attribut de tabulation. L'attribut a été ajouté au véritable élément `nav`, sans affaiblir ni supprimer le test.

Le run CI précédent sur le commit `27da480` avait signalé 1 test unitaire en échec et 1 194 réussis ; cette correction cible précisément l'assertion de navigation. Aucun nouveau run CI complet sur `5a2546d` n'était disponible au moment de cet addendum : le correctif ne doit donc pas être présenté comme validé par toute la CI.

### Déploiement Vercel observé

Déploiement : `dpl_EYHnHRSEGYFtxUXjBLQVvkE1bxQS`  
SHA source : `5a2546d`  
URL : `https://pactora-6a4rncwrg-jeuxmanpro-stars-projects.vercel.app`  
État final : **ERROR** (`npm run build` exit 1).

La cause n'est pas une erreur de compilation applicative : le script `prebuild` `scripts/check-production-env.mjs` a correctement bloqué le déploiement de production. Les trois prérequis manquants signalés par Vercel sont :

- `SUPABASE_SECRET_KEY` ou `SUPABASE_SERVICE_ROLE_KEY` côté serveur ;
- `NEXT_PUBLIC_APP_URL` configurée avec un domaine de production personnalisé vérifié, pas le hostname Vercel ;
- un projet Supabase de production distinct de `pactora-dev`.

**Décision : conserver ce garde-fou.** Ne pas le désactiver, ne pas faire passer `pactora-dev` pour la production et ne pas injecter de secrets inventés. Le déploiement automatique depuis `main` est bien déclenché, mais il ne peut devenir prêt tant que les prérequis d'exploitation ne sont pas configurés.

### Prochain bloc prioritaire

1. Relancer/obtenir une CI complète verte sur le HEAD actuel et corriger toute vraie régression restante.
2. Préparer le dossier d'environnement de production et les contrôles de configuration, sans stocker de secrets dans Git.
3. Provisionner un Supabase de production séparé, puis configurer les secrets Vercel et le domaine vérifié avec l'accord du propriétaire.
4. Après déploiement, exécuter les tests de fumée Auth/RLS/Storage, les parcours métier et la recette multi-tenant.

Ce pointage ne certifie pas 80 % : le pourcentage reste non validé tant qu'une matrice de recette pondérée n'a pas été exécutée.

---

## Addendum — 1er janvier 2027, 03:52 UTC — correction CI et audit ciblé

### CI : cause réelle identifiée et correction poussée

- Run GitHub Actions #7597 sur `5a2546d` : échec à l'étape des tests unitaires ; PostgreSQL/migrations, intégration DB, TypeScript et ESLint ont réussi.
- Résultat exact : **1 194 tests réussis, 1 échec, 162 fichiers de test dont 1 en échec**.
- Cause : deux tests de contrat imposaient des règles opposées pour le même élément de navigation. Le test `workspace-dashboard-contract.test.ts` exigeait `tabIndex={0}` afin de rendre la zone de navigation défilable au clavier ; `workspace-navigation.test.ts` interdisait cet attribut.
- Correction poussée directement sur `main` : commit `109a7c0d548e2899ed450dcfaa592abfa04262c7` (`test(a11y): align navigation keyboard access contract`). Le test de contrat exige désormais la même règle d'accessibilité que le test dashboard.
- **Validation après correction encore en attente** au moment du relevé : aucun run GitHub Actions n'était encore retourné pour le SHA `109a7c0`. Ne pas marquer la CI verte avant le résultat complet.

### Audit Supabase ciblé — observations, pas verdict de sécurité

Projet examiné en lecture seule : `pactora-dev` (`iuwnpzmosyoeixdtlbae`). Aucune migration, révocation ou modification de configuration n'a été appliquée.

- 160 fonctions `SECURITY DEFINER` de `public` sont exécutables par `authenticated`.
- 140/160 définitions contiennent une référence directe à `auth.uid()`.
- 108/160 contiennent un appel à l'un des helpers organisationnels recherchés (`can_manage_org`, `can_edit_org`, `is_org_admin`, `is_org_member`).
- 20 ne contiennent pas de référence directe à `auth.uid()`, et 52 ne contiennent aucun de ces quatre appels. **Ces comptes sont des indicateurs de tri, pas des vulnérabilités prouvées** : certains flux sont fondés sur des jetons, des capacités Storage, ou délèguent l'autorisation à une autre fonction.
- Les fonctions marketplace d'enregistrement inspectées délèguent la publication à `publish_marketplace_pact_package`, qui vérifie que `auth.uid()` correspond au publisher et que l'acteur peut gérer l'organisation. Les fonctions de tarification vérifient aussi l'identité et les droits sur l'organisation du package.
- Les fonctions de formulaire public consultées ne retournent que les formulaires publiés ; les résultats statistiques sont exposés uniquement lorsque `publicResults=true`.
- La fonction Storage `can_upload_supplier_rfq_object` vérifie l'existence d'un ticket non consommé et non expiré pour le chemin exact ; elle reste à tester contre les cas de réutilisation et de course.
- Les 27 fonctions anon-exécutables précédemment comparées à l'allowlist correspondent aux signatures déjà autorisées ; aucune signature anon inattendue n'a été détectée par cette comparaison.
- Les 41 objets RLS sans policy observés précédemment n'accordent pas de privilèges table directs à `anon` ou `authenticated` dans le contrôle effectué. Cela ne remplace pas la revue des fonctions privilégiées.
- L'option Supabase Auth de protection contre les mots de passe compromis demeure désactivée.

### Suite de l'audit

1. Examiner les 20 fonctions sans référence directe à `auth.uid()` une par une, puis les 52 fonctions sans helper organisationnel reconnu, en suivant les appels délégués et les grants.
2. Ajouter des tests négatifs à deux organisations pour les opérations métier et les RPC sensibles ; couvrir aussi les rôles owner/admin/manager/member/viewer.
3. Tester les fonctions de portail et Storage avec jetons expirés, révoqués, consommés, mauvais chemins et appels concurrents.
4. Activer la protection contre les mots de passe compromis dans le dashboard Supabase avant ouverture publique.
5. Ne pas révoquer les 160 fonctions en bloc : les RPC peuvent être nécessaires au fonctionnement normal et certaines protections sont dans le corps ou dans des fonctions appelées.

### Déploiement

Le dernier déploiement Vercel contrôlé après le commit de documentation `ffab90e` est `dpl_6gKhBwg65PbDQHvqcH69xzwzUrQM`, état **ERROR**. Le journal confirme que `prebuild` a arrêté la construction sur les trois prérequis de production déjà consignés : secret serveur Supabase, URL de domaine personnalisé vérifiée et projet Supabase distinct de `pactora-dev`. Ce n'est pas une erreur TypeScript du code applicatif. Aucun déploiement du commit correctif `109a7c0` n'était encore visible au relevé.

### Mesure de progression

Le chiffre de 80 % reste un **objectif**, pas une mesure acquise. La CI, les tests multi-tenant, les parcours E2E, la revue complète des RPC, les performances mesurées, les intégrations et la mise en production doivent être évalués par une matrice de recette pondérée avant de publier un pourcentage global.
