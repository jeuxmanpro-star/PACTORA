import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { getAgendaDateKey, getContractObligationAgendaEvents, hasAgendaSourceOverflow } from "@/lib/agenda";
import { AgendaWorkspace, type AgendaEvent } from "./agenda-workspace";
import "./agenda.css";

export const dynamic = "force-dynamic";

export default async function OrganizationAgendaPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));
  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();
  if (context.organizationError || !context.organization) notFound();

  const canViewContracts = ["owner", "admin", "manager"].includes(context.membership.role);
  const [{ data: tasks, error: tasksError, count: tasksCount }, { data: invoices, error: invoicesError, count: invoicesCount },
    { data: obligations, error: obligationsError, count: obligationsCount }, { data: contracts, error: contractsError, count: contractsCount }] = await Promise.all([
    context.supabase.from("organization_tasks")
      .select("id,title,status,priority,due_at,assigned_to", { count: "exact" })
      .eq("organization_id", organizationId)
      .not("due_at", "is", null)
      .order("due_at", { ascending: true })
      .limit(250),
    context.supabase.from("sales_documents")
      .select("id,document_number,status,due_date,total_minor,currency", { count: "exact" })
      .eq("organization_id", organizationId)
      .in("status", ["sent", "overdue", "partially_paid"])
      .not("due_date", "is", null)
      .order("due_date", { ascending: true })
      .limit(250),
    canViewContracts
      ? context.supabase.from("contract_obligations")
          .select("id,contract_id,title,status,due_date,obligation_type", { count: "exact" })
          .eq("organization_id", organizationId)
          .in("status", ["open", "in_progress"])
          .not("due_date", "is", null)
          .order("due_date", { ascending: true })
          .limit(500)
      : Promise.resolve({ data: [], error: null, count: null }),
    canViewContracts
      ? context.supabase.from("contracts")
          .select("id,contract_number,status", { count: "exact" })
          .eq("organization_id", organizationId)
          .eq("status", "active")
          .limit(500)
      : Promise.resolve({ data: [], error: null, count: null }),
  ]);

  const sourceOverflow = hasAgendaSourceOverflow({
    tasks: tasksCount ?? 0,
    invoices: invoicesCount ?? 0,
    obligations: obligationsCount ?? 0,
    contracts: contractsCount ?? 0,
  });

  const timeZone = context.organization.timezone || "UTC";
  const events: AgendaEvent[] = [
    ...(tasks ?? []).flatMap((task): AgendaEvent[] => {
      if (!task.due_at) return [];
      return [{
        id: "task-" + task.id,
        title: task.title,
        date: getAgendaDateKey(task.due_at, timeZone),
        kind: "task",
        status: task.status,
        priority: task.priority,
        href: "/app/" + organizationId + "/tasks",
        detail: "Échéance de tâche",
      }];
    }),
    ...getContractObligationAgendaEvents(organizationId, obligations ?? [], contracts ?? []),
    ...(invoices ?? []).flatMap((invoice): AgendaEvent[] => {
      if (!invoice.due_date) return [];
      return [{
        id: "invoice-" + invoice.id,
        title: "Facture " + invoice.document_number,
        date: invoice.due_date,
        kind: "invoice",
        status: invoice.status,
        priority: invoice.status === "overdue" ? "high" : "normal",
        href: "/app/" + organizationId + "/receivables",
        detail: "Échéance client · " + String(invoice.total_minor) + " " + invoice.currency,
      }];
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "fr"));

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={context.organization.name}
      active="calendar"
      canViewAudit={["owner", "admin"].includes(context.membership.role)}
      canManageTeam={["owner", "admin"].includes(context.membership.role)}
      canManageFinance={["owner", "admin", "manager"].includes(context.membership.role)}
    >
      <main className="workspace-content agenda-page">
        <section className="workspace-intro agenda-intro">
          <p className="eyebrow">ORGANISATION / PLANIFICATION</p>
          <h1>Agenda.</h1>
          <p>Retrouvez les échéances de vos tâches, de vos factures et de vos engagements contractuels dans un calendrier commun, selon le fuseau horaire de votre organisation.</p>
        </section>
        {tasksError || invoicesError || obligationsError || contractsError
          ? <section className="workspace-section"><p className="auth-error">Impossible de charger toutes les échéances. L’agenda n’affiche pas de résultat partiel.</p></section>
          : <AgendaWorkspace events={events} timeZone={timeZone} today={getAgendaDateKey(new Date().toISOString(), timeZone)} sourceOverflow={sourceOverflow} />}
      </main>
    </WorkspaceShell>
  );
}
