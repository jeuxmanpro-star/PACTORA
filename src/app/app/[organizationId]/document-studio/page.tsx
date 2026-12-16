import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { documentTemplateSchema, getDefaultDocumentTemplate, documentKinds } from "@/lib/document-design";
import { DocumentDesignStudio } from "./document-design-studio";

export const dynamic = "force-dynamic";

export default async function DocumentStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }, { data: rows, error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_document_templates")
      .select("id,name,document_type,style_id,config,is_default,revision")
      .eq("organization_id", organizationId).is("archived_at", null)
      .order("updated_at", { ascending: false }).limit(200),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  const templates = (rows ?? []).flatMap((row) => {
    const parsed = documentTemplateSchema.safeParse({ ...row.config, id: row.id, name: row.name, documentType: row.document_type, styleId: row.style_id, isDefault: row.is_default });
    return parsed.success ? [parsed.data] : [];
  });
  const canManage = ["owner", "admin", "manager"].includes(membership.role);
  const hasAllKinds = new Set(templates.map((item) => item.documentType));
  const builtInCount = documentKinds.filter((kind) => !hasAllKinds.has(kind)).length;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="document-studio" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={canManage}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">CRÉATION / IDENTITÉ DOCUMENTAIRE</p>
        <h1>Le studio de vos documents.</h1>
        <p>Un modèle dédié à chaque document : facture, devis, reçu, contrat, bon de commande, certificat et bien plus. Personnalisez la composition, les couleurs, les polices, les marges et les blocs.</p>
      </section>
      {error ? <section className="workspace-section"><p className="auth-error">La bibliothèque de modèles n’a pas pu être chargée. Vérifiez que la migration du studio documentaire est appliquée.</p></section> : <>
        <section className="workspace-section">
          <div className="document-studio-intro-grid">
            <article><strong>{templates.length}</strong><span>Modèles personnalisés</span></article>
            <article><strong>{documentKinds.length}</strong><span>Familles documentaires</span></article>
            <article><strong>{builtInCount}</strong><span>Familles à personnaliser</span></article>
          </div>
        </section>
        <DocumentDesignStudio organizationId={organizationId} templates={templates} canManage={canManage}/>
      </>}
    </main>
  </WorkspaceShell>;
}
