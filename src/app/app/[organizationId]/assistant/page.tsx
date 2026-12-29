import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { getOrganizationContext } from "@/lib/supabase/organization-context";
import { getPactorAIConfig } from "@/lib/pactor-ai";
import { PACTOR_AI_CONSENT_VERSION } from "@/lib/pactor-ai-shared";
import { AssistantWorkspace } from "./assistant-workspace";
import "./assistant.css";

export const dynamic = "force-dynamic";

export default async function AssistantPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));
  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();
  if (context.organizationError || !context.organization) notFound();
  const canManageAi = ["owner", "admin"].includes(context.membership.role);
  const aiConfig = getPactorAIConfig(process.env);
  const providerConfigured = Boolean(aiConfig);
  const { data: rows, error } = await context.supabase.rpc("get_organization_ai_settings", {
    p_organization_id: organizationId, p_required_consent_version: PACTOR_AI_CONSENT_VERSION,
  });
  const settings = Array.isArray(rows) ? rows[0] : rows;
  const aiEnabled = !error && settings?.provider_enabled === true;
  const { data: documentRows } = await context.supabase
    .from("documents")
    .select("id,title")
    .eq("organization_id", organizationId)
    .eq("status", "active")
    .is("archived_at", null)
    .order("updated_at", { ascending: false })
    .limit(40);
  const documentIds = (documentRows ?? []).map((document) => document.id);
  const { data: versionRows } = documentIds.length ? await context.supabase
    .from("document_versions")
    .select("id,document_id,version_number,mime_type,original_filename,created_at,byte_size")
    .eq("organization_id", organizationId)
    .in("document_id", documentIds)
    .order("version_number", { ascending: false })
    .limit(100) : { data: [] };
  const documentTitles = new Map((documentRows ?? []).map((document) => [document.id, document.title]));
  const seenDocuments = new Set<string>();
  const assistantDocuments = (versionRows ?? []).flatMap((version) => {
    if (seenDocuments.has(version.document_id) || !["application/pdf", "text/plain", "text/csv"].includes(version.mime_type) || Number(version.byte_size) < 1 || Number(version.byte_size) > 10 * 1024 * 1024) return [];
    seenDocuments.add(version.document_id);
    return [{
      versionId: version.id,
      title: documentTitles.get(version.document_id) ?? version.original_filename,
      filename: version.original_filename,
      versionNumber: version.version_number,
      mimeType: version.mime_type,
    }];
  });

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={context.organization.name} active="assistant"
      canManageTeam={canManageAi} canManageFinance={["owner", "admin", "manager"].includes(context.membership.role)}>
      <main className="workspace-content pactor-ai-page">
        <section className="workspace-intro pactor-ai-intro">
          <p className="eyebrow">PACTOR-AI · INTELLIGENCE MÉTIER</p>
          <h1>Votre copilote d’organisation.</h1>
          <p>Comprenez vos données et les outils PACTORA dans un espace conversationnel sécurisé.</p>
        </section>
        <AssistantWorkspace organizationId={organizationId} organizationName={context.organization.name}
          currency={context.organization.currency_code || "XOF"} canManageAi={canManageAi} aiEnabled={aiEnabled} providerConfigured={providerConfigured} modelName={aiConfig?.model ?? null} documents={assistantDocuments} />
      </main>
    </WorkspaceShell>
  );
}
