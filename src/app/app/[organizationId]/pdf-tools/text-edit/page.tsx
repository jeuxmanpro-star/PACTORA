import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PdfTextReplacementTool } from "./pdf-text-replacement-tool";

export const dynamic = "force-dynamic";

export default async function PdfTextEditPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="pdf" canManageFinance={["owner", "admin", "manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA · PDF STUDIO</p>
        <h1>Remplacer du texte dans un PDF</h1>
        <p>Modifiez des lignes de texte existantes et exportez une copie sans envoyer le fichier au serveur.</p>
      </section>
      <PdfTextReplacementTool />
    </main>
  </WorkspaceShell>;
}
