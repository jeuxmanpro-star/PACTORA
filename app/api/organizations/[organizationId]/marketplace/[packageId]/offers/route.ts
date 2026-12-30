import { NextResponse } from "next/server";
import { toMinorUnits } from "@/lib/marketplace/commerce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function PUT(request: Request, { params }: { params: Promise<{ organizationId: string; packageId: string }> }) {
  const { organizationId, packageId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(packageId)) {
    return NextResponse.json({ error: "Référence invalide." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Modification tarifaire réservée aux responsables." }, { status: 403 });
  }

  let body: { saleMode?: string; currency?: string; amount?: number };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }

  const saleMode = String(body.saleMode ?? "");
  const currency = String(body.currency ?? "XOF").toUpperCase();
  const amount = Number(body.amount ?? 0);
  if (!["free", "paid"].includes(saleMode) || !["XOF", "XAF", "EUR", "USD"].includes(currency)) {
    return NextResponse.json({ error: "Mode ou devise invalide." }, { status: 400 });
  }
  if (saleMode === "paid" && (!Number.isFinite(amount) || amount <= 0
    || ((currency === "XOF" || currency === "XAF") && !Number.isInteger(amount))
    || ((currency === "EUR" || currency === "USD") && Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001))) {
    return NextResponse.json({ error: "Prix invalide : FCFA sans décimales, EUR/USD avec deux décimales maximum." }, { status: 400 });
  }

  let amountMinor = 0;
  try { amountMinor = saleMode === "free" ? 0 : toMinorUnits(amount, currency); }
  catch { return NextResponse.json({ error: "Prix invalide." }, { status: 400 }); }

  const { data: offer, error } = await supabase.rpc("set_marketplace_pact_offer", {
    p_package_id: packageId,
    p_sale_mode: saleMode,
    p_currency: currency,
    p_amount_minor: amountMinor,
  }).single();

  if (error) {
    return NextResponse.json({
      error: error.code === "42501" ? "Accès refusé : vous devez gérer l’organisation qui a publié cette ressource." : "Impossible d’enregistrer ce tarif.",
    }, { status: error.code === "42501" ? 403 : 409 });
  }

  return NextResponse.json({
    success: true,
    offer,
    message: "Nouvelle version tarifaire enregistrée. L’historique des anciens tarifs est conservé.",
  }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
