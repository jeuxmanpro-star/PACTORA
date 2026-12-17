import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createReceiptShareToken, hashReceiptShareToken } from "@/lib/receipt-share-token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: {
  params: Promise<{ organizationId: string; receiptId: string }>;
}) {
  const { organizationId, receiptId } = await params;
  if (!UUID.test(organizationId) || !UUID.test(receiptId)) {
    return NextResponse.json({ error: "Reçu introuvable." }, { status: 404 });
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Corps de requête invalide." }, { status: 400 }); }
  const expiryDays = typeof body === "object" && body !== null && "expiryDays" in body
    ? (body as { expiryDays?: unknown }).expiryDays
    : 7;
  if (!Number.isInteger(expiryDays) || Number(expiryDays) < 1 || Number(expiryDays) > 30) {
    return NextResponse.json({ error: "La durée doit être comprise entre 1 et 30 jours." }, { status: 400 });
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!appUrl) return NextResponse.json({ error: "URL publique de l’application non configurée." }, { status: 503 });
  let baseUrl: URL;
  try { baseUrl = new URL(appUrl); }
  catch { return NextResponse.json({ error: "URL publique de l’application invalide." }, { status: 503 }); }
  if (baseUrl.protocol !== "https:" && baseUrl.hostname !== "localhost") {
    return NextResponse.json({ error: "L’URL publique doit utiliser HTTPS." }, { status: 503 });
  }

  const token = createReceiptShareToken();
  const expiresAt = new Date(Date.now() + Number(expiryDays) * 24 * 60 * 60 * 1000).toISOString();
  const { data: linkId, error } = await supabase.rpc("create_payment_receipt_share_link", {
    target_organization_id: organizationId,
    target_receipt_id: receiptId,
    target_token_hash: hashReceiptShareToken(token),
    target_expires_at: expiresAt,
  });
  if (error || typeof linkId !== "string") {
    return NextResponse.json({ error: "Impossible de créer le lien de partage." }, { status: error?.code === "42501" ? 403 : 400 });
  }

  return NextResponse.json({ error: "URL publique de l’application non configurée. Révoquez ce lien et configurez NEXT_PUBLIC_APP_URL." }, { status: 503 });
  }
  let baseUrl: URL;
  try { baseUrl = new URL(appUrl); }
  catch { return NextResponse.json({ error: "URL publique de l’application invalide." }, { status: 503 }); }
  if (baseUrl.protocol !== "https:" && baseUrl.hostname !== "localhost") {
    return NextResponse.json({ error: "L’URL publique doit utiliser HTTPS." }, { status: 503 });
  }

  return NextResponse.json({
    id: linkId,
    url: new URL(`/receipt-share/${token}`, baseUrl).toString(),
    expiresAt,
  }, { headers: { "Cache-Control": "no-store" } });
}
