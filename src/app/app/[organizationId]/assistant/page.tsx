import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { AssistantWorkspace } from "./assistant-workspace";
import "./assistant.css";

export const dynamic = "force-dynamic";

export default async function AssistantPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));

  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();
  if (context.organizationError || !context.organization) notFound();

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={context.organization.name}
      active="assistant"
      canManageTeam={["owner", "admin"].includes(context.membership.role)}
      canManageFinance={["owner", "admin", "manager"].includes(context.membership.role)}
    >
      <main className="workspace-content pactor-ai-page">
        <section className="workspace-intro pactor-ai-intro">
          <p className="eyebrow">PACTOR-AI · INTELLIGENCE MÉTIER</p>
          <h1>Votre copilote d’organisation.</h1>
          <p>Comprenez vos données et les outils PACTORA dans un espace conversationnel sécurisé.</p>
        </section>
        <AssistantWorkspace
          organizationId={organizationId}
          organizationName={context.organization.name}
          currency={context.organization.currency_code || "XOF"}
        />
      </main>
    </WorkspaceShell>
  );
}
