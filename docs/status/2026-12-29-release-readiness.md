# PACTORA — état des blocages de mise en ligne

Date : 29 décembre 2026  
Branche contrôlée : `main`  
Projet Vercel : `pactora`

## État du code et de la validation

- Le code source et les changements de finition de l'espace de travail sont intégrés à `main`.
- La CI du commit contrôlé `5e1d2dfd05b8dc3d255d719f33cefbfd6f47c80c` est en file d'attente ; aucun résultat vert n'est encore établi.
- Les exécutions précédentes ont été annulées lorsqu'un commit plus récent est arrivé. Il faut retenir le résultat du SHA le plus récent, pas celui d'un commit intermédiaire.

## Blocages Vercel observés

Le dernier déploiement Production contrôlé a échoué au contrôle d'environnement avant la compilation applicative. Les messages du build signalent :

1. `SUPABASE_SERVICE_ROLE_KEY` absent.
2. `NEXT_PUBLIC_APP_URL` doit être l'URL HTTPS du domaine de production vérifié, pas un hostname Vercel Preview.
3. Le projet Supabase de production ne doit pas être `pactora-dev` ; un projet de production distinct doit être provisionné et configuré.

Le contrôle de production ne doit pas être désactivé pour contourner ces exigences. La clé service-role doit être ajoutée directement dans les variables Vercel Production/Preview appropriées ; elle ne doit jamais être copiée dans Git ou dans une conversation.

## Erreurs runtime constatées

Les logs Vercel des dernières 24 heures exposent un groupe d'erreurs :

- Route : `/api/cron/webhook-deliveries`
- Message : `Supabase service role is not configured.`
- Fréquence observée : 83 occurrences, 59 utilisateurs, première occurrence le 25 décembre 2026 et dernière le 29 décembre 2026 à 08:31 UTC.

Cette erreur est cohérente avec l'absence de la clé serveur. Le correctif durable est la configuration du secret dans Vercel et l'utilisation d'un projet Supabase de production dédié. Ne pas supprimer le contrôle serveur ni remplacer la clé par une clé publique.

## Configuration Auth Supabase

L'Advisor signale la protection des mots de passe compromis désactivée. La documentation Supabase indique que la protection HaveIBeenPwned est réservée aux plans Pro et supérieurs ; elle n'est pas incluse dans Free. Aucune montée en gamme ni modification de réglage n'a été effectuée.

Référence : https://supabase.com/docs/guides/auth/password-security

## Domaine

Le contrôle précédent via le catalogue de domaines Vercel avait indiqué `pactora.net` disponible à 13,50 USD pour la première année au moment de la vérification. Ce résultat de disponibilité n'est ni une réservation ni une validation juridique.

Avant tout achat :
- refaire la disponibilité et le prix final au moment du paiement ;
- effectuer la recherche d'antériorité de marque OAPI à l'identique et en similarité ;
- vérifier les usages commerciaux préexistants du nom PACTORA ;
- acheter seulement après confirmation explicite du titulaire et du prix final.

Aucun domaine n'a été acheté ni réservé.

## Ordre de sortie recommandé

1. Laisser terminer la CI sur le SHA courant et corriger toute régression.
2. Créer/configurer le projet Supabase de production, puis ajouter ses URL et clés dans Vercel sans exposer les secrets.
3. Valider le domaine et renseigner `NEXT_PUBLIC_APP_URL`.
4. Déployer une Preview avec les variables adéquates, vérifier Auth, données multi-tenant, stockage privé, signature, paiements et tâches planifiées.
5. Promouvoir en Production seulement après validation fonctionnelle et de sécurité.

Un déploiement `READY` sur un ancien SHA n'est pas la preuve que la version courante est publiée.
