import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string; transactionId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(organizationId: string) {
  if (!uuid.test(organizationId)) return { response: NextResponse.json({ error: "Organisation introuvable." }, { status: 404 }) };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return { response: NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 }) };
  }
  return { supabase };
}

export async function POST(_request: Request, { params }: Context) {
  const { organizationId, transactionId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(transactionId)) {
    return NextResponse.json({ error: "Référence de demande PI-SPI invalide." }, { status: 422 });
  }

  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }

  try {
    // Never accept end2endId from the browser: resolve it from this organization's PI-SPI request.
    const paymentRequest = await client.getPaymentRequest(transactionId);
    if (!paymentRequest.endToEndId) {
      return NextResponse.json({
        error: "PI-SPI n'a pas encore communiqué l'identifiant de bout en bout. Actualisez la demande plus tard.",
        requestStatus: paymentRequest.status,
      }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }
    const verification = await client.verifyReceivedPayment(paymentRequest.endToEndId);
    return NextResponse.json({
      transactionId,
      endToEndId: verification.endToEndId,
      status: verification.status,
      requestStatus: paymentRequest.status,
      verifiedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof PispiError && error.status
      ? (error.status === 401 || error.status === 403 ? 422 : error.status === 404 ? 409 : 502)
      : 422;
    return NextResponse.json({
      error: error instanceof PispiError ? error.message : "Vérification du paiement PI-SPI impossible.",
    }, { status, headers: { "Cache-Control": "private, no-store" } });
  } finally {
    await client.close();
  }
}
