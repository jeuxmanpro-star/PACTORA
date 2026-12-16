import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { markAllNotificationsReadAction, markNotificationReadAction } from "@/app/app/notification-actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
};

export default async function NotificationsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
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

  const [{ data: notifications, error: notificationsError }, { count: unreadCount }] = await Promise.all([
    supabase.from("user_notifications")
      .select("id,notification_type,title,body,href,created_at,read_at")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false }).limit(100) as unknown as Promise<{ data: NotificationRow[] | null; error: { message: string } | null }>,
    supabase.from("user_notifications")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId).is("read_at", null),
  ]);
  const rows = notifications ?? [];

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="notifications">
    <main className="workspace-content notification-page">
      <section className="workspace-intro notification-hero" data-glass-host><GlassLayer material="clear" blur={0.16}/><div className="notification-hero-copy">
        <p className="eyebrow">ESPACE DE TRAVAIL / CENTRE DE NOTIFICATIONS</p>
        <h1>Votre activité, au bon moment.</h1>
        <p>Retrouvez les validations à effectuer, les échéances à venir et les retards qui nécessitent une action.</p></div><div className="notification-hero-orb" aria-hidden="true"><span>↗</span><i/><b/></div>
      </section>
      <section className="workspace-section notification-panel" data-glass-host><GlassLayer material="clear" blur={0.18}/>
        <div className="workspace-section-heading">
          <div><p className="eyebrow">HISTORIQUE PERSONNEL</p><h2>Notifications</h2></div>
          <span>{unreadCount ?? 0} non lue(s)</span>
        </div>
        {unreadCount ? <form action={markAllNotificationsReadAction} className="notification-page-toolbar">
          <input type="hidden" name="organizationId" value={organizationId}/>
          <button type="submit">Tout marquer comme lu</button>
        </form> : null}
        {notificationsError ? <p className="auth-error">L’historique des notifications n’a pas pu être chargé.</p> : null}
        {!rows.length && !notificationsError ? <div className="workspace-empty"><p>Aucune notification enregistrée dans cet espace.</p></div> : null}
        <div className="notification-page-list">
          {rows.map(item => <article className={item.read_at ? "notification-page-item" : "notification-page-item is-unread"} data-glass-host key={item.id}><GlassLayer material="clear" blur={0.12}/>
            <div className="notification-page-copy">
              <span className="notification-page-type">{typeLabels[item.notification_type] ?? "Information"}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
              <time dateTime={item.created_at}>{new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short", timeZone: organization.timezone }).format(new Date(item.created_at))}</time>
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
        {rows.length === 100 ? <p className="notification-page-limit">Les 100 notifications les plus récentes sont affichées.</p> : null}
      </section>
    </main>
  </WorkspaceShell>;
}
