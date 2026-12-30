import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { VoucherRegister } from "./voucher-register";

export const dynamic = "force-dynamic";

export default async function VoucherRegisterPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  const [{ data: vouchers, error: voucherError }, { data: redemptions, error: redemptionError }] = await Promise.all([
    supabase.from("commercial_vouchers_safe").select(
      "id,voucher_number,kind,code_hint,currency,value_mode,value_minor,percent_basis_points,balance_minor,minimum_purchase_minor,valid_from,valid_until,max_redemptions,redemption_count,status,recipient_name,created_at",
    ).eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(100),
    supabase.from("commercial_voucher_redemptions").select(
      "id,voucher_id,source_reference,currency,discount_minor,redeemed_at",
    ).eq("organization_id", organizationId).order("redeemed_at", { ascending: false }).limit(100),
  ]);

  if (voucherError || redemptionError) {
    return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="slipStudio">
      <main className="workspace-content">
        <section className="workspace-intro"><p className="eyebrow">PACTORA · COMMERCE</p><h1>Registre des bons</h1>
          <p>Le registre n’a pas pu être chargé. Actualisez la page ou vérifiez les migrations de votre environnement.</p>
          <Link href={`/app/${organizationId}/slip-studio`}>Retour au Studio de reçus et bons</Link>
        </section>
      </main>
    </WorkspaceShell>;
  }

  const canRedeem = ["owner", "admin", "manager", "member"].includes(membership.role);
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="slipStudio">
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA · COMMERCE & FIDÉLITÉ</p>
        <h1>Registre des bons</h1>
        <p>Suivez les bons d’achat, cadeaux et coupons émis par votre organisation, contrôlez leur solde et conservez l’historique de chaque utilisation.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
          <Link className="button button-secondary" href={`/app/${organizationId}/slip-studio`}>Créer un bon dans le Studio</Link>
        </div>
      </section>
      <VoucherRegister organizationId={organizationId} vouchers={(vouchers ?? []) as never} redemptions={(redemptions ?? []) as never} canRedeem={canRedeem} />
    </main>
  </WorkspaceShell>;
}
