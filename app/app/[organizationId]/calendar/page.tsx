import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { getAgendaDateKey, getContractObligationAgendaEvents, hasAgendaSourceOverflow } from "@/lib/agenda";
import { AgendaWorkspace, type AgendaEvent } from "./agenda-workspace";
import "./agenda.css";

export const dynamic = "force-dynamic";

const TASK_LIMIT = 250;
const INVOICE_LIMIT = 250;
const CONTRACT_LIMIT = 500;
const OBLIGATION_LIMIT = 500;

export default async function OrganizationAgendaPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));
  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();
  if (context.organizationError || !context.organization) notFound();

  const canViewContracts = ["owner", "admin", "manager"].includes(context.membership.role);
  // Fetch one sentinel row beyond each display limit. This detects truncation
  // without asking PostgREST to calculate an expensive exact count.
  const [{ data: tasks, error: tasksError }, { data: invoices, error: invoicesError },
    { data: obligations, error: obligationsError }, { data: contracts, error: contractsError }] = await Promise.all([
    context.supabase.from("organization_tasks")
      .select("id,title,status,priority,due_at,assigned_to")
      .eq("organization_id", organizationId)
      .not("due_at", "is", null)
      .order("due_at", { ascending: true })
      .limit(TASK_LIMIT + 1),
    context.supabase.from("sales_documents")
      .select("id,document_number,status,due_date,total_minor,currency")
      .eq("organization_id", organizationId)
      .in("status", ["sent", "overdue", "partially_paid"])
      .not("due_date", "is", null)
      .order("due_date", { ascending: true })
      .limit(INVOICE_LIMIT + 1),
    canViewContracts
      ? context.supabase.from("contract_obligations")
          .select("id,contract_id,title,status,due_date,obligation_type")
          .eq("organization_id", organizationId)
          .in("status", ["open", "in_progress"])
          .not("due_date", "is", null)
          .order("due_date", { ascending: true })
          .limit(OBLIGATION_LIMIT + 1)
      : Promise.resolve({ data: [], error: null, count: null }),
    canViewContracts
      ? context.supabase.from("contracts")
          .select("id,contract_number,status")
          .eq("organization_id", organizationId)
          .eq("status", "active")
          .limit(CONTRACT_LIMIT + 1)
      : Promise.resolve({ data: [], error: null, count: null }),
  ]);

  const sourceOverflow = hasAgendaSourceOverflow({
    tasks: tasks?.length ?? 0,
    invoices: invoices?.length ?? 0,
    obligations: obligations?.length ?? 0,
    contracts: contracts?.length ?? 0,
  });
  // The extra row is only a truncation signal; never expose it as a calendar event.
  const visibleTasks = (tasks ?? []).slice(0, TASK_LIMIT);
  const visibleInvoices = (invoices ?? []).slice(0, INVOICE_LIMIT);
  const visibleObligations = (obligations ?? []).slice(0, OBLIGATION_LIMIT);
  const visibleContracts = (contracts ?? []).slice(0, CONTRACT_LIMIT);

  const timeZone = context.organization.timezone || "UTC";
  const events: AgendaEvent[] = [
    ...visibleTasks.flatMap((task): AgendaEvent[] => {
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
    ...getContractObligationAgendaEvents(organizationId, visibleObligations, visibleContracts),
    ...visibleInvoices.flatMap((invoice): AgendaEvent[] => {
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
