import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/app/notification-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  buildNotificationHref,
  getNotificationTypes,
  NOTIFICATION_PAGE_SIZE,
  parseNotificationFilters,
} from "@/lib/notification-inbox";
import styles from "./notifications.module.css";

export const dynamic = "force-dynamic";

type NotificationRow = {
  id: string;
  notification_type: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  read_at: string | null;
};

const typeLabels: Record<string, string> = {
  contract_approval: "Gouvernance contractuelle",
  obligation_reminder: "Rappel d’échéance",
  obligation_escalation: "Escalade contractuelle",
  task_assigned: "Nouvelle tâche",
  task_updated: "Mise à jour de tâche",
  task_due_soon: "Échéance proche",
  task_overdue: "Tâche en retard",
};

const statusFilters = [
  { value: "all", label: "Toutes" },
  { value: "unread", label: "Non lues" },
  { value: "read", label: "Déjà lues" },
] as const;

const categoryFilters = [
  { value: "all", label: "Tous les sujets" },
  { value: "tasks", label: "Tâches" },
  { value: "contracts", label: "Contrats" },
  { value: "obligations", label: "Obligations" },
] as const;

export default async function NotificationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ organizationId }, rawSearchParams] = await Promise.all([params, searchParams]);
  const filters = parseNotificationFilters(rawSearchParams);
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") notFound();

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name,timezone").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const categoryTypes = getNotificationTypes(filters.category);
  let filteredCountQuery = supabase.from("user_notifications")
    .select("id", { count: "exact", head: true }).eq("organization_id", organizationId);
  if (categoryTypes) filteredCountQuery = filteredCountQuery.in("notification_type", categoryTypes);
  if (filters.status === "unread") filteredCountQuery = filteredCountQuery.is("read_at", null);
  if (filters.status === "read") filteredCountQuery = filteredCountQuery.not("read_at", "is", null);

  const [{ count: totalCount, error: totalError }, { count: unreadCount, error: unreadError }, { count: filteredCount, error: filteredError }] = await Promise.all([
    supabase.from("user_notifications").select("id", { count: "exact", head: true }).eq("organization_id", organizationId),
    supabase.from("user_notifications").select("id", { count: "exact", head: true }).eq("organization_id", organizationId).is("read_at", null),
    filteredCountQuery,
  ]);

  const countError = Boolean(totalError || unreadError || filteredError);
  const safeTotalCount = totalCount ?? 0;
  const safeUnreadCount = unreadCount ?? 0;
  const safeFilteredCount = filteredCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(safeFilteredCount / NOTIFICATION_PAGE_SIZE));
  const currentPage = Math.min(filters.page, totalPages);
  const from = (currentPage - 1) * NOTIFICATION_PAGE_SIZE;
  const to = from + NOTIFICATION_PAGE_SIZE - 1;

  let listQuery = supabase.from("user_notifications")
    .select("id,notification_type,title,body,href,created_at,read_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .range(from, to);
  if (categoryTypes) listQuery = listQuery.in("notification_type", categoryTypes);
  if (filters.status === "unread") listQuery = listQuery.is("read_at", null);
  if (filters.status === "read") listQuery = listQuery.not("read_at", "is", null);
  const { data: notifications, error: notificationsError } = await listQuery as unknown as {
    data: NotificationRow[] | null;
    error: { message: string } | null;
  };
  const rows = notifications ?? [];
  const timezone = organization.timezone || "UTC";

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="notifications">
    <main className={"workspace-content notification-page " + styles.inbox}>
      <section className="workspace-intro">
        <p className="eyebrow">ESPACE DE TRAVAIL / CENTRE DE NOTIFICATIONS</p>
        <h1>Votre activité, au bon moment.</h1>
        <p>Retrouvez les validations à effectuer, les échéances à venir et les retards qui nécessitent une action.</p>
      </section>

      <section className={styles.overview} aria-label="Résumé des notifications">
        <article className={styles.stat}><span>Notifications reçues</span><strong>{countError ? "—" : safeTotalCount}</strong><small>Dans cet espace et votre périmètre personnel</small></article>
        <article className={styles.stat}><span>À consulter</span><strong>{countError ? "—" : safeUnreadCount}</strong><small>Notifications encore non lues</small></article>
        <article className={styles.stat}><span>Déjà consultées</span><strong>{countError ? "—" : Math.max(0, safeTotalCount - safeUnreadCount)}</strong><small>Historique conservé</small></article>
      </section>

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">BOÎTE DE RÉCEPTION</p><h2>Votre historique</h2></div>
          <span>{countError ? "Comptage indisponible" : safeFilteredCount + " résultat(s)"}</span>
        </div>

        <div className={styles.filters} aria-label="Filtres des notifications">
          <nav className={styles.filterGroup} aria-label="État de lecture">
            <span className={styles.filterLabel}>Afficher</span>
            {statusFilters.map(item => <Link key={item.value}
              className={filters.status === item.value ? styles.filterLink + " " + styles.filterLinkActive : styles.filterLink}
              href={buildNotificationHref(organizationId, filters, { status: item.value, page: 1 })}
              aria-current={filters.status === item.value ? "page" : undefined}>{item.label}</Link>)}
          </nav>
          <nav className={styles.filterGroup} aria-label="Catégorie de notification">
            <span className={styles.filterLabel}>Catégorie</span>
            {categoryFilters.map(item => <Link key={item.value}
              className={filters.category === item.value ? styles.filterLink + " " + styles.filterLinkActive : styles.filterLink}
              href={buildNotificationHref(organizationId, filters, { category: item.value, page: 1 })}
              aria-current={filters.category === item.value ? "page" : undefined}>{item.label}</Link>)}
          </nav>
        </div>

        {filters.category === "all" && filters.status !== "read" && safeUnreadCount > 0
          ? <form action={markAllNotificationsReadAction} className="notification-page-toolbar">
              <input type="hidden" name="organizationId" value={organizationId}/>
              <button type="submit">Tout marquer comme lu</button>
            </form>
          : null}

        {countError ? <p className="auth-error">Les compteurs de notifications ne sont pas entièrement disponibles.</p> : null}
        {notificationsError ? <p className="auth-error">L’historique des notifications n’a pas pu être chargé.</p> : null}
        {!rows.length && !notificationsError ? <div className={styles.empty}>Aucune notification ne correspond à ces filtres.</div> : null}

        <div className="notification-page-list">
          {rows.map(item => <article className={item.read_at ? "notification-page-item" : "notification-page-item is-unread"} key={item.id}>
            <div className="notification-page-copy">
              <span className="notification-page-type">{typeLabels[item.notification_type] ?? "Information"}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
              <time dateTime={item.created_at}>{new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: timezone }).format(new Date(item.created_at))}</time>
            </div>
            <div className="notification-page-actions">
              <Link href={item.href}>Ouvrir le dossier</Link>
              {!item.read_at ? <form action={markNotificationReadAction}>
                <input type="hidden" name="notificationId" value={item.id}/>
                <input type="hidden" name="organizationId" value={organizationId}/>
                <button type="submit">Marquer comme lue</button>
              </form> : <span>Lue</span>}
            </div>
          </article>)}
        </div>

        {safeFilteredCount > 0 ? <nav className={styles.pagination} aria-label="Pagination des notifications">
          <Link className={currentPage > 1 ? styles.pageLink : styles.pageLink + " " + styles.pageLinkDisabled}
            href={buildNotificationHref(organizationId, filters, { page: Math.max(1, currentPage - 1) })}
            aria-disabled={currentPage <= 1}>← Précédent</Link>
          <span className={styles.pageNumber}>Page {currentPage} sur {totalPages} · {safeFilteredCount} résultat(s)</span>
          <Link className={currentPage < totalPages ? styles.pageLink : styles.pageLink + " " + styles.pageLinkDisabled}
            href={buildNotificationHref(organizationId, filters, { page: Math.min(totalPages, currentPage + 1) })}
            aria-disabled={currentPage >= totalPages}>Suivant →</Link>
        </nav> : null}
      </section>
    </main>
  </WorkspaceShell>;
}
