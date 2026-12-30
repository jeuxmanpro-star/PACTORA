import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SignatureStudio } from "./signature-studio";
import "./signature.css";

export const dynamic = "force-dynamic";

export default async function SignatureStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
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
    supabase.from("organization_memberships").select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="signatureStudio">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · SIGNATURE & DOCUMENTS</p>
          <h1>Studio de signature.</h1>
          <p>Dessinez ou importez une signature, ajustez son apparence, exportez-la en PNG transparent ou en SVG et conservez-la dans la bibliothèque privée de votre organisation.</p>
        </section>
        <SignatureStudio organizationId={organizationId} />
      </main>
    </WorkspaceShell>
  );
}
