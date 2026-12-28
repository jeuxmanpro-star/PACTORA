import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PdfTemplateStudioLoader } from "./pdf-template-studio-loader";

export const dynamic = "force-dynamic";

export default async function PdfTemplateStudioPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  const canManageTemplates = ["owner", "admin", "manager"].includes(membership.role);

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="templateStudio"
      canManageFinance={canManageTemplates}
    >
      <main className="workspace-content">
        <nav className="document-detail-breadcrumb" aria-label="Fil d’Ariane">
          <Link href={`/app/${organizationId}/files`}>← Documents &amp; fichiers</Link>
          <span aria-hidden="true">/</span>
          <span>Studio PDF</span>
        </nav>
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · CRÉATION DOCUMENTAIRE</p>
          <h1>Studio de modèles PDF</h1>
          <p>Concevez des modèles réutilisables pour vos factures, devis, reçus et documents professionnels.</p>
        </section>
        <PdfTemplateStudioLoader organizationId={organizationId} canManageTemplates={canManageTemplates} />
      </main>
    </WorkspaceShell>
  );
}
