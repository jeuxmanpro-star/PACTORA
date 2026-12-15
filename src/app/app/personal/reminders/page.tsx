import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { markPersonalDocumentReminderReadAction } from "../reminder-actions";

type ReminderRow = {
  id: string;
  document_id: string;
  expires_on: string;
  checkpoint: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  superseded_at: string | null;
};

const checkpointLabels: Record<string, string> = {
  expires_30d: "Dans 30 jours",
  expires_7d: "Dans 7 jours",
  expires_1d: "Demain",
  expires_today: "Aujourd’hui",
  overdue_1d: "En retard",
  overdue_7d: "Retard · 7 jours",
  overdue_30d: "Retard · 30 jours",
};

export const dynamic = "force-dynamic";

export default async function PersonalRemindersPage() {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data, error }, { count: unreadCount }] = await Promise.all([
    supabase.from("personal_document_reminders")
      .select("id,document_id,expires_on,checkpoint,title,body,created_at,read_at,superseded_at")
      .eq("owner_user_id", auth.user.id)
      .is("superseded_at", null)
      .order("created_at", { ascending: false })
      .limit(100) as unknown as Promise<{ data: ReminderRow[] | null; error: { message: string } | null }>,
    supabase.from("personal_document_reminders")
      .select("id", { count: "exact", head: true })
      .eq("owner_user_id", auth.user.id)
      .is("read_at", null)
      .is("superseded_at", null),
  ]);

  const reminders = data ?? [];

  return <WorkspaceShell active="personal">
    <main className="workspace-content notification-page">
      <section className="workspace-intro">
        <p className="eyebrow">ESPACE PERSONNEL / SUIVI DES ÉCHÉANCES</p>
        <h1>Ne laissez pas expirer vos documents.</h1>
        <p>Les rappels sont créés automatiquement à partir des dates renseignées dans votre coffre privé. Ils restent personnels et ne sont jamais partagés avec vos organisations.</p>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">RAPPELS PERSONNELS</p><h2>Échéances de mes documents</h2></div>
          <span>{unreadCount ?? 0} non lu(s)</span>
        </div>
        {error ? <p className="auth-error" role="alert">Impossible de charger les rappels personnels.</p> : null}
        {!reminders.length && !error ? <div className="workspace-empty"><h3>Aucun rappel pour le moment.</h3><p>Ajoutez une date d’expiration à un document pour activer son suivi automatique.</p><Link href="/app/personal">Retourner au coffre ↗</Link></div> : null}
        <div className="notification-page-list">
          {reminders.map(item => <article className={item.read_at ? "notification-page-item" : "notification-page-item is-unread"} key={item.id}>
            <div className="notification-page-copy">
              <span className="notification-page-type">{checkpointLabels[item.checkpoint] ?? "Rappel d’échéance"}</span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
              <time dateTime={item.created_at}>Créé le {new Date(item.created_at).toLocaleString("fr-FR")}</time>
            </div>
            <div className="notification-page-actions">
              <Link href={`/app/personal/${item.document_id}`}>Ouvrir le document</Link>
              {!item.read_at ? <form action={markPersonalDocumentReminderReadAction}>
                <input type="hidden" name="reminderId" value={item.id}/>
                <button type="submit">Marquer comme lu</button>
              </form> : <span>Lu</span>}
            </div>
          </article>)}
        </div>
        {reminders.length === 100 ? <p className="notification-page-limit">Les 100 rappels les plus récents sont affichés.</p> : null}
      </section>
    </main>
  </WorkspaceShell>;
}
