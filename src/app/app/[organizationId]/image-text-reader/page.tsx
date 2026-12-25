import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ImageTextReader } from "./image-text-reader";

export const dynamic = "force-dynamic";

export default async function ImageTextReaderPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);

  if (!organization || membership?.status !== "active") notFound();

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="imageText">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · RECONNAISSANCE LOCALE</p>
          <h1>Lecture de texte sur image</h1>
          <p>Extrayez le texte d’une photo ou d’une capture, sélectionnez les lignes détectées, corrigez le résultat et exportez-le. Le traitement s’effectue dans votre navigateur.</p>
        </section>
        {membership.role === "viewer"
          ? <p className="team-governance-note">Votre rôle autorise la consultation, mais pas l’utilisation des outils de création.</p>
          : <ImageTextReader />}
      </main>
    </WorkspaceShell>
  );
}
