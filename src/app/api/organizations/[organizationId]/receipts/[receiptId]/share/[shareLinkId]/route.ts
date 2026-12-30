import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function DELETE(_request: Request, { params }: {
  params: Promise<{ organizationId: string; receiptId: string; shareLinkId: string }>;
}) {
  const { organizationId, receiptId, shareLinkId } = await params;
  if (![organizationId, receiptId, shareLinkId].every((value) => UUID.test(value))) {
    return NextResponse.json({ error: "Lien introuvable." }, { status: 404 });
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: link, error: lookupError } = await supabase.from("payment_receipt_share_links")
    .select("id,receipt_id")
    .eq("id", shareLinkId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (lookupError || !link || link.receipt_id !== receiptId) {
    return NextResponse.json({ error: "Lien introuvable." }, { status: 404 });
  }

  const { data, error } = await supabase.rpc("revoke_payment_receipt_share_link", {
    target_organization_id: organizationId,
    target_share_link_id: shareLinkId,
  });
  if (error) return NextResponse.json({ error: "Impossible de révoquer ce lien." }, { status: error.code === "42501" ? 403 : 400 });
  return NextResponse.json({ revoked: data === true }, { headers: { "Cache-Control": "no-store" } });
}
