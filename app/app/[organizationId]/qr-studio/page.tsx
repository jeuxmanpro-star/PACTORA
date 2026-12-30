import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { QrStudio } from "./qr-studio";

export const dynamic = "force-dynamic";

export default async function QrStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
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

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="qrStudio">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · OUTILS & CRÉATION</p>
          <h1>Studio QR Code</h1>
          <p>Créez des QR Codes personnalisés pour vos liens, documents, produits et supports imprimés.</p>
        </section>
        <QrStudio />
      </main>
    </WorkspaceShell>
  );
}
