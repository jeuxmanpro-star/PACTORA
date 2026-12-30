import { notFound, redirect } from "next/navigation";
import "@/app/image-editor-vendor.css";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ImageStudio } from "./image-studio";

export const dynamic = "force-dynamic";

export default async function ImageStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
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

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="imageStudio">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · CRÉATION VISUELLE</p>
          <h1>Atelier image</h1>
          <p>Retouchez vos visuels avec des outils avancés, sans envoyer vos images au serveur PACTORA.</p>
        </section>
        <ImageStudio organizationId={organizationId} canManageAssets={["owner", "admin", "manager"].includes(membership.role)} />
      </main>
    </WorkspaceShell>
  );
}
