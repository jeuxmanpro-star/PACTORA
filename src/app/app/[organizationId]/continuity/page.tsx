import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getAgendaDateKey } from "@/lib/agenda";
import { buildContinuitySummary, sortContinuityEvents, type ContinuityEvent } from "@/lib/continuity";
import "./continuity.css";

export const dynamic = "force-dynamic";
const SOURCE_LIMIT = 500;
const labels: Record<string, string> = { task: "Tâche", invoice: "Facture", obligation: "Engagement" };
const statusLabels: Record<string, string> = { open: "À faire", in_progress: "En cours", completed: "Terminée", cancelled: "Annulée", sent: "Envoyée", overdue: "En retard", partially_paid: "Partiellement réglée", fulfilled: "Réalisée", waived: "Levée" };

export default async function ContinuityPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: membership }, { data: organization }] = await Promise.all([
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organizations").select("id,name,timezone").eq("id", organizationId).maybeSingle(),
  ]);
  if (membership?.status !== "active" || !organization) notFound();

  const canViewContracts = ["owner", "admin", "manager"].includes(membership.role);
  const [{ data: tasks, error: tasksError }, { data: invoices, error: invoicesError }, { data: obligations, error: obligationsError }] = await Promise.all([
    supabase.from("organization_tasks").select("id,title,status,due_at,created_at").eq("organization_id", organizationId).not("due_at", "is", null).order("due_at", { ascending: true }).limit(SOURCE_LIMIT + 1),
    supabase.from("sales_documents").select("id,document_number,status,due_date,issue_date,document_type").eq("organization_id", organizationId).eq("document_type", "invoice").in("status", ["sent", "accepted", "partially_paid", "overdue"]).not("due_date", "is", null).order("due_date", { ascending: true }).limit(SOURCE_LIMIT + 1),
    canViewContracts
      ? supabase.from("contract_obligations").select("id,title,status,due_date,contract_id").eq("organization_id", organizationId).in("status", ["open", "in_progress"]).not("due_date", "is", null).order("due_date", { ascending: true }).limit(SOURCE_LIMIT + 1)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: organization.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const today = [dateParts.find((part) => part.type === "year")?.value, dateParts.find((part) => part.type === "month")?.value, dateParts.find((part) => part.type === "day")?.value].join("-");
  const events: ContinuityEvent[] = [
    ...(tasks ?? []).slice(0, SOURCE_LIMIT).map((task) => ({ id: "task-" + task.id, kind: "task" as const, title: task.title, description: "Échéance de tâche", date: getAgendaDateKey(task.due_at!, organization.timezone || "UTC"), status: task.status, href: `/app/${organizationId}/tasks` })),
    ...(invoices ?? []).slice(0, SOURCE_LIMIT).map((invoice) => ({ id: "invoice-" + invoice.id, kind: "invoice" as const, title: "Facture " + invoice.document_number, description: "Facturation client", date: invoice.due_date!, status: invoice.status, href: `/app/${organizationId}/receivables` })),
    ...(obligations ?? []).slice(0, SOURCE_LIMIT).map((obligation) => ({ id: "obligation-" + obligation.id, kind: "obligation" as const, title: obligation.title, description: "Obligation contractuelle", date: obligation.due_date!, status: obligation.status, href: `/app/${organizationId}/contracts` })),
  ];
  const sorted = sortContinuityEvents(events);
  const summary = buildContinuitySummary(sorted, today);
  const sourceError = tasksError || invoicesError || obligationsError;
  const truncated = (tasks?.length ?? 0) > SOURCE_LIMIT || (invoices?.length ?? 0) > SOURCE_LIMIT || (obligations?.length ?? 0) > SOURCE_LIMIT;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="calendar" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={["owner", "admin", "manager"].includes(membership.role)}>
    <main className="workspace-content continuity-page">
      <WorkspaceModuleRail organizationId={organizationId} active="continuity" showOperations={["owner", "admin"].includes(membership.role)} />
      <section className="workspace-intro"><p className="eyebrow">PACTORA SIGNATURE · CONTINUITY</p><h1>Rien ne se perd entre la promesse et sa preuve.</h1><p>Une chronologie commune des échéances déjà enregistrées dans vos tâches, factures et engagements contractuels. Chaque élément conserve son module source et ses droits d’accès.</p></section>
      {sourceError ? <section className="workspace-section"><p className="auth-error">La chronologie ne peut pas être complète : au moins une source est indisponible. Rechargez la page ou consultez directement les modules concernés.</p></section> : <>
        <section className="continuity-metrics" aria-label="Synthèse des engagements"><article><span>ÉLÉMENTS SUIVIS</span><strong>{summary.total}</strong><small>Dans les sources chargées</small></article><article><span>EN COURS</span><strong>{summary.open}</strong><small>Non clôturés</small></article><article className={summary.overdue ? "is-alert" : ""}><span>EN RETARD</span><strong>{summary.overdue}</strong><small>À examiner en priorité</small></article><article><span>À VENIR</span><strong>{summary.upcoming}</strong><small>Échéances futures</small></article></section>
        {truncated && <p className="continuity-warning" role="status">Une source dépasse {SOURCE_LIMIT} éléments. Cette vue affiche un aperçu limité ; les modules sources restent la référence complète.</p>}
        <section className="continuity-next"><div><p className="eyebrow">PROCHAINE ÉCHÉANCE OUVERTE</p>{summary.next ? <><h2>{summary.next.title}</h2><p>{labels[summary.next.kind]} · {summary.next.date} · {statusLabels[summary.next.status] ?? summary.next.status}</p></> : <><h2>Tout est à jour dans les éléments chargés.</h2><p>Aucune échéance ouverte à venir n’a été trouvée.</p></>}</div>{summary.next && <Link href={summary.next.href}>Ouvrir la source ↗</Link>}</section>
        <section className="continuity-timeline" aria-labelledby="continuity-timeline-title"><header><div><p className="eyebrow">FIL OPÉRATIONNEL</p><h2 id="continuity-timeline-title">Engagements et échéances</h2></div><span>{sorted.length} élément(s)</span></header>
          {sorted.length ? <ol>{sorted.map((event) => <li key={event.id} className={event.date < today && !["completed", "cancelled", "fulfilled", "waived", "paid", "void"].includes(event.status) ? "is-overdue" : ""}><time dateTime={event.date}>{new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(event.date + "T12:00:00"))}</time><span className={"continuity-kind is-" + event.kind}>{labels[event.kind]}</span><div><strong>{event.title}</strong><small>{event.description}</small></div><span className="continuity-status">{statusLabels[event.status] ?? event.status.replaceAll("_", " ")}</span><Link href={event.href}>Voir ↗</Link></li>)}</ol> : <div className="continuity-empty"><strong>Votre chronologie commencera ici.</strong><p>Ajoutez une échéance à une tâche, une facture ou une obligation contractuelle pour la voir apparaître automatiquement.</p><div><Link href={`/app/${organizationId}/tasks`}>Créer une tâche</Link><Link href={`/app/${organizationId}/receivables`}>Voir les factures</Link><Link href={`/app/${organizationId}/contracts`}>Gérer les contrats</Link></div></div>}
        </section>
        <p className="continuity-footnote">PACTORA Continuity ne crée pas d’événements fictifs et ne modifie aucune donnée source. Les éléments affichés sont lus avec la session de l’utilisateur et les politiques d’accès de son organisation.</p>
      </>}
    </main>
  </WorkspaceShell>;
}
