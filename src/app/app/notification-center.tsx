import Link from "next/link";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { markAllNotificationsReadAction, markNotificationReadAction } from "./notification-actions";

function safeNotificationHref(value: string, organizationId: string): string {
  const fallback = `/app/${encodeURIComponent(organizationId)}/notifications`;
  try {
    const target = new URL(value, "https://pactora.invalid");
    if (!value.startsWith("/") || target.origin !== "https://pactora.invalid") return fallback;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return fallback;
  }
}

type NotificationRow = {
  id: string;
  organization_id: string;
  notification_type: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  read_at: string | null;
};

function relativeTime(value: string): string {
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "Date inconnue";
  const minutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "À l’instant";
  if (minutes < 60) return `Il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "Hier" : `Il y a ${days} j`;
}

export async function NotificationCenter({ organizationId }: { organizationId: string }) {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return null;
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;

  const [{ data: notifications }, { count }] = await Promise.all([
    supabase.from("user_notifications")
      .select("id,organization_id,notification_type,title,body,href,created_at,read_at")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(8) as unknown as Promise<{ data: NotificationRow[] | null }>,
    supabase.from("user_notifications")
      .select("id", { count: "exact", head: true }).eq("organization_id", organizationId).is("read_at", null),
  ]);
  const rows = notifications ?? [];
  const unreadCount = count ?? 0;

  return (
    <details className="notification-center">
      <summary aria-label={`Notifications, ${unreadCount} non lue(s)`}>
        <span className="notification-bell" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span>
        <span>Notifications</span>
        {unreadCount > 0 ? <b>{unreadCount > 99 ? "99+" : unreadCount}</b> : null}
      </summary>
      <section className="notification-popover" aria-label="Centre de notifications">
        <header>
          <div><strong>Votre activité</strong><span>{unreadCount} non lue(s)</span></div>
          {unreadCount > 0 ? (
            <form action={markAllNotificationsReadAction}>
              <input type="hidden" name="organizationId" value={organizationId}/>
              <button type="submit">Tout marquer comme lu</button>
            </form>
          ) : null}
        </header>
        {rows.length ? (
          <div className="notification-list">
            {rows.map(item => (
              <article className={item.read_at ? "notification-item" : "notification-item is-unread"} key={item.id}>
                <div className="notification-item-copy">
                  <strong>{item.title}</strong>
                  <p>{item.body}</p>
                  <time dateTime={item.created_at}>{relativeTime(item.created_at)}</time>
                </div>
                <div className="notification-item-actions">
                  <Link href={safeNotificationHref(item.href, organizationId)}>Ouvrir</Link>
                  {!item.read_at ? (
                    <form action={markNotificationReadAction}>
                      <input type="hidden" name="notificationId" value={item.id}/>
                      <input type="hidden" name="organizationId" value={organizationId}/>
                      <button type="submit" aria-label={`Marquer comme lue : ${item.title}`}>Marquer comme lue</button>
                    </form>
                  ) : <span className="notification-read-label">Lue</span>}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="notification-empty">Aucune notification pour le moment.</p>}
        <footer className="notification-popover-footer"><Link href={`/app/${organizationId}/notifications`}>Voir tout l’historique</Link></footer>
      </section>
    </details>
  );
}
