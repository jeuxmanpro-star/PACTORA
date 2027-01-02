import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignatureImageStudio } from "@/components/signatures/signature-image-studio";
import { SignaturePad } from "@/components/signatures/signature-pad";
import { SignaturePlacementStudio } from "@/components/signatures/signature-placement-studio";
import { MultiPagePdfSignatureStudio } from "@/components/signatures/multi-page-pdf-signature-studio";
import { SignatureAssetLibrary } from "@/components/signatures/signature-asset-library";

export default async function SignatureWorkspacePage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") redirect("/app");

  const canViewAudit = ["owner", "admin"].includes(membership.role);
  const canManageFinance = ["owner", "admin", "manager"].includes(membership.role);
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageFinance}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">{organization.name} / SIGNATURES</p>
        <h1>Atelier de signature.</h1>
        <p>Préparez une signature graphique réutilisable. Le circuit de signature documentaire et ses preuves sont gérés séparément.</p>
        <div className="workspace-actions"><Link className="quiet-button" href={`/app/${organizationId}/files`}>Ouvrir le coffre documentaire</Link></div>
      </section>
      <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">SIGNATURE MANUSCRITE</p><h2>Dessiner une signature</h2></div></div><SignaturePad /></section>
      <section className="workspace-section"><SignatureImageStudio /></section>
      <section className="workspace-section"><SignatureAssetLibrary organizationId={organizationId} /></section>
      <section className="workspace-section"><MultiPagePdfSignatureStudio /></section>
      <section className="workspace-section"><SignaturePlacementStudio /></section>
    </main>
  </WorkspaceShell>;
}
