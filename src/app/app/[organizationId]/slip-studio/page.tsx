import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SlipStudioLoader } from "./slip-studio-loader";

export const dynamic = "force-dynamic";

export default async function SlipStudioPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  const canSave = ["owner", "admin", "manager", "member"].includes(membership.role);
  const canManage = ["owner", "admin", "manager"].includes(membership.role);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="slipStudio">
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">PACTORA · OUTILS & CRÉATION</p><h1>Reçus, tickets & bons</h1><p>Composez un ticket de caisse, un reçu, un bon d’achat, un bon cadeau ou un coupon, choisissez son style et son papier, puis imprimez-le ou gardez-le en PDF.</p><p><Link href={`/app/${organizationId}/vouchers`}>Consulter le registre des bons émis →</Link></p></section>
      <SlipStudioLoader organizationId={organizationId} userId={auth.user.id} organizationName={organization.name} canSave={canSave} canManage={canManage} />
    </main>
  </WorkspaceShell>;
}
