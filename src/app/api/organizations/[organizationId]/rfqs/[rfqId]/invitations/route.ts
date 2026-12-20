import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupplierRfqToken, hashSupplierRfqToken } from "@/lib/supplier-rfq-token";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ organizationId: string; rfqId: string }> }) {
  const { organizationId, rfqId } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(rfqId) ||
      typeof body !== "object" || body === null || !("supplierContactId" in body) ||
      typeof body.supplierContactId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.supplierContactId) ||
      !("expiryDays" in body) || typeof body.expiryDays !== "number" || !Number.isInteger(body.expiryDays) || Number(body.expiryDays) < 1 || Number(body.expiryDays) > 30) {
    return NextResponse.json({ error: "Paramètres d’invitation invalides." }, { status: 400 });
  }
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Session expirée." }, { status: 401 });
  const token = createSupplierRfqToken();
  const { data, error } = await supabase.rpc("create_supplier_rfq_invitation", {
    target_organization_id: organizationId,
    target_rfq_id: rfqId,
    target_supplier_contact_id: body.supplierContactId,
    target_token_hash: hashSupplierRfqToken(token),
    target_expiry_days: Number(body.expiryDays),
  });
  const link = Array.isArray(data) ? data[0] : data;
  if (error || !link?.id || !link?.expires_at) {
    const message = error?.code === "42501" ? "Votre rôle ne permet pas d’inviter ce fournisseur."
      : error?.code === "23514" ? "Ce fournisseur n’est pas éligible ou la consultation n’est plus ouverte."
      : "Impossible de créer l’invitation fournisseur.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  const url = new URL("/supplier-rfq", request.url);
  url.hash = token;
  return NextResponse.json({ id: link.id, url: url.toString(), expiresAt: link.expires_at }, {
    headers: { "Cache-Control": "private, no-store, max-age=0", "Referrer-Policy": "no-referrer" },
  });
}
