import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { getAgendaDateKey } from "@/lib/agenda";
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
  const [{ data: tasks, error: tasksError }, { data: invoices, error: invoicesError },
    { data: obligations, error: obligationsError }, { data: contracts, error: contractsError }] = await Promise.all([
    context.supabase.from("organization_tasks")
      .select("id,title,status,priority,due_at,assigned_to")
      .eq("organization_id", organizationId)
      .not("due_at", "is", null)
      .order("due_at", { ascending: true })
      .limit(250),
    context.supabase.from("sales_documents")
      .select("id,document_number,status,due_date,total_minor,currency")
      .eq("organization_id", organizationId)
      .in("status", ["sent", "overdue", "partially_paid"])
      .not("due_date", "is", null)
      .order("due_date", { ascending: true })
      .limit(250),
    canViewContracts
      ? context.supabase.from("contract_obligations")
          .select("id,contract_id,title,status,due_date,obligation_type")
          .eq("organization_id", organizationId)
          .in("status", ["open", "in_progress"])
          .not("due_date", "is", null)
          .order("due_date", { ascending: true })
          .limit(500)
      : Promise.resolve({ data: [], error: null }),
    canViewContracts
      ? context.supabase.from("contracts")
          .select("id,contract_number,status")
          .eq("organization_id", organizationId)
          .eq("status", "active")
          .limit(500)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const timeZone = context.organization.timezone || "UTC";
  const activeContracts = new Map((contracts ?? []).map((contract) => [contract.id, contract.contract_number]));
  const obligationTypeLabels: Record<string, string> = {
    deliverable: "Livrable", payment: "Paiement", milestone: "Jalon",
    compliance: "Conformité", renewal: "Renouvellement", other: "Engagement",
  };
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
    ...(obligations ?? []).flatMap((obligation): AgendaEvent[] => {
      if (!obligation.due_date || !activeContracts.has(obligation.contract_id)) return [];
      return [{
        id: "obligation-" + obligation.id,
        title: obligation.title,
        date: obligation.due_date,
        kind: "obligation",
        status: obligation.status,
        priority: "normal",
        href: "/app/" + organizationId + "/contracts/" + obligation.contract_id,
        detail: "Contrat " + activeContracts.get(obligation.contract_id) + " · " + (obligationTypeLabels[obligation.obligation_type] ?? "Engagement"),
      }];
    }),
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
          <p>Retrouvez les échéances de vos tâches et de vos factures dans un calendrier commun, selon le fuseau horaire de votre organisation.</p>
        </section>
        {tasksError || invoicesError || obligationsError || contractsError
          ? <section className="workspace-section"><p className="auth-error">Impossible de charger toutes les échéances. L’agenda n’affiche pas de résultat partiel.</p></section>
          : <AgendaWorkspace events={events} timeZone={timeZone} today={getAgendaDateKey(new Date().toISOString(), timeZone)} />}
      </main>
    </WorkspaceShell>
  );
}
