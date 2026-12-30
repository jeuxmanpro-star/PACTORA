# PACTORA — boîte de réception et traitement des retours

Date : 30 décembre 2026  
Branche : `main`

## Résultat utilisateur

Les membres d'une organisation peuvent envoyer un retour produit privé. Les propriétaires et administrateurs peuvent consulter les retours de l'espace, les filtrer par statut et faire évoluer leur traitement. Les changements de statut sont inscrits dans le journal d'activité.

## Parcours livré

- Formulaire de retour conservé : catégorie, note, message et page concernée.
- Historique personnel conservé pour chaque auteur.
- Boîte de réception supplémentaire visible uniquement aux rôles owner/admin.
- Compteurs par statut et filtre (nouveau, en examen, traité, clôturé).
- Mise à jour optimiste avec retour arrière et message d'erreur en cas d'échec réseau/serveur.
- Limite d'affichage de 100 messages récents pour éviter une liste non bornée.
- Le contenu des retours est rendu comme texte, sans interprétation HTML.

## Autorisation et audit

- La page admin vérifie le rôle actif depuis le contexte d'organisation.
- Le handler PATCH vérifie à nouveau la session et le rôle owner/admin sur chaque requête.
- La migration ajoute des politiques RLS dédiées pour la lecture admin et la modification du seul statut.
- Les membres ordinaires conservent une lecture limitée à leurs propres messages et aucune permission UPDATE.
- Les champs de message, note, auteur, organisation et date de création ne sont pas modifiables par le flux de triage.
- Un trigger PostgreSQL écrit `feedback.status_changed` dans `audit_logs`, avec uniquement les états précédent/suivant.
- La fonction de trigger est SECURITY DEFINER, sans droit d'exécution direct accordé aux rôles client.
- Le quota existant de cinq soumissions par utilisateur et par heure est conservé.

## Fichiers concernés

- `src/lib/feedback.ts` et `src/lib/feedback.test.ts`
- `src/app/api/organizations/[organizationId]/feedback/route.ts`
- `src/app/app/[organizationId]/feedback/page.tsx`
- `src/app/app/[organizationId]/feedback/feedback-inbox.tsx`
- `src/app/app/[organizationId]/feedback/feedback.css`
- `src/lib/audit.ts` et `src/lib/audit.test.ts`
- `supabase/migrations/20261230080000_organization_feedback_admin_triage.sql`
- `scripts/db-integration/organization-feedback.sql`

## Vérifications à effectuer

- Tests unitaires de validation des statuts et de présentation d'audit ajoutés.
- Test d'intégration DB étendu pour contrôler les privilèges, politiques RLS et triggers.
- Exécuter `npm run typecheck`, `npm test` et `npm run test:db` sur le SHA final.
- Appliquer la migration uniquement dans un environnement Supabase autorisé, puis vérifier owner/admin/member et l'isolation entre deux organisations.
- Vérifier visuellement le formulaire et la boîte de réception sur mobile et desktop.

## Limites

- La migration est committée, mais aucune base distante n'a été modifiée par cette phase.
- La boîte de réception est limitée aux 100 retours les plus récents ; recherche, export et affectation à un responsable ne sont pas inclus.
- Le statut n'a pas encore de workflow de SLA ou de notifications aux auteurs.
- Le succès du parcours complet dépend de l'application de la migration et de la validation CI sur le SHA final.

## Références de conception

- Supabase RLS : https://supabase.com/docs/guides/database/postgres/row-level-security
- OWASP Authorization Cheat Sheet : https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- Next.js Route Handlers : https://nextjs.org/docs/app/getting-started/route-handlers

Les contrôles suivent le principe du refus par défaut, de l'autorisation par requête et de la défense en profondeur entre handler et base de données. Aucun secret ni fournisseur externe n'est requis pour cette fonctionnalité.
