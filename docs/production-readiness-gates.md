# PACTORA — portes de sortie avant production

Dernière vérification : 28 décembre 2026. Ce document décrit les contrôles réellement observés dans les environnements connectés. Il ne constitue pas une attestation de conformité juridique ou de sécurité.

## 1. Données et résidence — blocage avant données clients

- Le seul projet Supabase PACTORA visible est `pactora-dev`, projet `iuwnpzmosyoeixdtlbae`, région `eu-west-1` (Irlande), statut `ACTIVE_HEALTHY`.
- Les variables Vercel de l’environnement **Production** pointent actuellement `NEXT_PUBLIC_SUPABASE_URL` vers ce projet de développement.
- Aucun projet Supabase PACTORA séparé, explicitement désigné comme production, n'a été trouvé dans l'organisation connectée.
- Supabase indique que le projet, Postgres, Auth et Storage sont hébergés dans la région primaire choisie ; les sauvegardes, journaux, fonctions et sous-traitants doivent aussi être pris en compte dans l'analyse de localisation.

**Décision de lancement :** ne pas ouvrir l'inscription à des clients ni collecter leurs documents réels sur cette configuration avant d'avoir validé la base de production, la cartographie des flux, les sous-traitants, les clauses contractuelles et les formalités applicables aux transferts internationaux.

## 2. Cadre burkinabè des données personnelles

La loi n° 037-2026/ALP du 3 août 2026, promulguée par le décret n° 2026-1034/PF du 22 septembre 2026, remplace la loi n° 001-2021/AN.

Points à intégrer à l'analyse de conformité de PACTORA :

- Article 13 : informer les personnes, au plus tard lors de la collecte, notamment sur l'identité du responsable, les finalités, les catégories de données, les destinataires, les droits, la durée de conservation, les transferts étrangers et le consentement lorsqu'il est requis.
- Articles 22 à 25 : registre des traitements pour les traitements à grande échelle, sécurité et confidentialité, notification de certaines violations dans les 48 heures, protection des données dès la conception.
- Articles 34 à 37 : formalités préalables ; l'article 37 soumet notamment les transferts vers un pays étranger à autorisation préalable.
- Articles 46 à 48 : conditions des transferts internationaux, garanties, clauses de confidentialité et de réversibilité, mesures techniques et organisationnelles.
- Article 67 : délai transitoire de six mois à compter de l'entrée en vigueur de la loi.

**Action requise :** faire confirmer par un conseil compétent et l'autorité burkinabè compétente le régime applicable au traitement de PACTORA, au transfert vers l'Irlande et aux sous-traitants. Ne pas présenter une politique de confidentialité générique comme une preuve de conformité.

Sources officielles :
- Texte promulgué : https://cil.bf/wp-content/uploads/2026/10/DECRET-N%C2%B02026-1034-PF.pdf
- Portail législatif de la CIL : https://cil.bf/?page_id=1017

## 3. Sécurité Supabase — audit approfondi obligatoire

Le contrôle Supabase du projet `pactora-dev` a signalé :

| Contrôle | Résultat observé | Traitement |
|---|---:|---|
| Fonctions SECURITY DEFINER exécutables par `anon` | 31 | Revoir fonction par fonction ; certaines sont des API publiques à jeton |
| Fonctions SECURITY DEFINER exécutables par `authenticated` | 162 | Vérifier authentification, autorisation tenant, search_path et privilèges |
| Protection contre mots de passe compromis | Désactivée | Activer si le plan Supabase et la configuration le permettent |
| Tables RLS activé sans politique | 37 | Vérifier qu'il s'agit bien de tables internes non exposées |
| Clés étrangères sans index | 303 | Prioriser les relations sollicitées par les parcours fréquents |
| Index inutilisés | 109 | Mesurer avant toute suppression ; ne pas supprimer à l'aveugle |

Ces alertes sont des constats de l'outil, pas la preuve que chaque fonction est exploitable. Plusieurs fonctions exposées sont conçues pour les API à secret, signatures publiques ou portails fournisseurs. **Ne pas appliquer un REVOKE global** : cela casserait des parcours légitimes. Vérifier chaque fonction, ses grants, ses contrôles internes et ses tests d'accès négatifs.

Référence : https://supabase.com/docs/guides/database/database-linter

## 4. Publication et exploitation

- La dernière livraison Vercel observée pour le commit `309bac9` était encore `QUEUED` lors du contrôle ; aucun succès de build n'est attesté ici.
- Le domaine personnalisé PACTORA n'est pas configuré.
- Le domaine ne doit pas être acheté avant la recherche d'antériorité de marque et la vérification des conflits de nom.
- Le paiement marchand CinetPay n'est pas activable sans identifiants marchands, configuration de production, validation du webhook et tests de rapprochement.
- Les coordonnées légales exactes de l'opérateur (dénomination, forme, siège, RCCM/IFU si applicables, contact) doivent être confirmées avant de publier des mentions légales.

## 5. Ordre de sortie recommandé

1. Confirmer l'entité opératrice et ses coordonnées légales.
2. Valider avec un conseil le régime de la loi 037-2026/ALP, les formalités et le transfert international vers les prestataires retenus.
3. Décider de l'architecture de production et du lieu d'hébergement ; créer un projet de production distinct seulement après validation des coûts et du cadre juridique.
4. Finaliser l'audit des fonctions privilégiées, RLS, Storage, Auth, secrets, sauvegardes et journalisation.
5. Exécuter le build et les tests complets sur le commit exact destiné à la production.
6. Valider les paiements réels, les remboursements, les webhooks et les conditions d'abonnement.
7. Publier les mentions légales, la politique de confidentialité, les conditions de service et la politique de conservation, après vérification juridique.
8. Vérifier la marque, acheter le domaine, configurer DNS/TLS et tester les parcours publics et authentifiés.

## 6. Règle de communication produit

Ne pas annoncer comme disponibles les modules encore en développement, les paiements non activés, les garanties de disponibilité non mesurées ou une conformité non validée. Les pages publiques doivent distinguer clairement les fonctionnalités opérationnelles, les fonctions en finalisation et la feuille de route.


## 7. Verrou de build production (29 décembre 2026)

Le contrôle précédent a établi que les variables Vercel Production pointaient encore vers le projet de développement `pactora-dev` et que le domaine personnalisé n'était pas configuré. Un déploiement commercial dans cet état risquerait de mélanger les données de test et les données clients.

Le script `scripts/check-production-env.mjs` est maintenant exécuté automatiquement par le cycle `prebuild` de npm. Pour `VERCEL_ENV=production`, il bloque le build si :

- `NEXT_PUBLIC_APP_URL` n'est pas un origin HTTPS propre sur un domaine personnalisé (pas le fallback `*.vercel.app`) ;
- l'URL Supabase pointe encore vers le projet `pactora-dev` connu ;
- l'URL et la clé anonyme Supabase, la clé service-role serveur, `CRON_SECRET` ou la clé AES-256 des secrets webhook sont absents ou invalides ;
- une clé Supabase privilégiée est exposée sous un nom `NEXT_PUBLIC_*`.

Les builds locaux et Vercel Preview ne sont pas bloqués par ce contrôle de production. Les tests unitaires couvrent le cas valide, les environnements non-production, le projet dev, le domaine Vercel de secours et les secrets invalides.

**Conséquence volontaire :** tant qu'un vrai projet Supabase Production et un domaine personnalisé vérifié ne sont pas configurés, Vercel Production doit échouer au build plutôt que publier l'application sur la base de développement. Le verrou ne crée pas ces ressources et ne déploie rien.


## 8. Recherche d'antériorité du nom et décision de domaine (29 décembre 2026)

Une recherche publique du nom exact `Pactora` révèle déjà plusieurs usages commerciaux actifs, y compris dans des secteurs très proches de PACTORA :

- `pactora.app` : logiciel de récupération de revenus et d'analyse des écarts contractuels/prix ; https://www.pactora.app/
- `pactora.fr` : service SaaS d'analyse des contrats et de détection des clauses à risque ; https://pactora.fr/
- `pactora.uk` : service d'analyse de contrats par IA ; https://www.pactora.uk/
- `pactora.ca` : assistant commercial qui automatise les réponses aux prospects ; https://pactora.ca/
- `pactoratech.com` : plateforme d'intelligence contractuelle et d'appels d'offres ; https://pactoratech.com/
- Une application mobile utilise également le nom `Pactora` pour le suivi des engagements et de l'argent : https://play.google.com/store/apps/details?id=com.pactora.sooubh

Ces résultats ne prouvent pas à eux seuls une contrefaçon ni l'impossibilité juridique d'utiliser le nom. Ils établissent cependant un risque de confusion commerciale et de référencement : plusieurs usages sont déjà dans le SaaS B2B, les contrats, les opérations et la gestion.

### Décision recommandée

**Ne pas acheter immédiatement `pactora.com`, `pactora.app` ou une variante proche en supposant que l'achat du domaine sécurise la marque.** La disponibilité du domaine et la disponibilité juridique de la marque sont deux vérifications différentes. L'usage de `pactora.app` est déjà publiquement associé à un produit SaaS voisin.

Avant tout achat :

1. faire une recherche de marque exacte, phonétique et similaire dans la WIPO Global Brand Database et dans les registres des marchés ciblés ; https://www.wipo.int/en/web/madrid-system/check-availability
2. faire examiner les classes pertinentes pour logiciels et SaaS (notamment classes de produits/services applicables) par un conseil en propriété intellectuelle ;
3. décider de conserver PACTORA uniquement si l'antériorité et le risque de confusion sont jugés acceptables ; sinon, choisir un nom distinctif avant la publication ;
4. seulement ensuite vérifier en temps réel le domaine exact via un registrar/RDAP, l'acheter et le configurer dans Vercel et Supabase Auth.

La disponibilité RDAP de `pactora.com` et de noms alternatifs n'a pas été établie par cette recherche ; aucun domaine n'est déclaré libre ou réservé. Cette étape ne réalise aucun achat.

Sources de méthode : WIPO recommande de rechercher les marques identiques ou similaires dans les pays et classes concernés ; l'INTA rappelle qu'un enregistrement de domaine ne confère pas à lui seul les droits de marque : https://www.inta.org/resources/for-smes/
