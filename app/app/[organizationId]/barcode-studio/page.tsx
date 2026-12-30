import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { BarcodeStudio } from "./barcode-studio";

export const dynamic = "force-dynamic";

export default async function BarcodeStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="barcodeStudio">
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">PACTORA · OUTILS & CRÉATION</p><h1>Studio code-barres</h1><p>Créez des codes-barres Code 39 personnalisés et exportez-les en SVG.</p></section>
      <BarcodeStudio />
    </main>
  </WorkspaceShell>;
}
