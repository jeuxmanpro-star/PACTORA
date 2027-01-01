import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";
import { readBoundedJsonObject } from "@/lib/http/request-body";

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

export async function PUT(request: Request, { params }: Context) {
  const { organizationId, transactionId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  if (!/^[A-Za-z0-9._:-]{1,64}$/.test(transactionId)) {
    return NextResponse.json({ error: "Référence de demande PI-SPI invalide." }, { status: 422 });
  }
  const parsed = await readBoundedJsonObject(request, 2_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Demande trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const decision = parsed.value.decision;
  if (typeof decision !== "boolean") return NextResponse.json({ error: "Une décision explicite est obligatoire." }, { status: 422 });
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  try {
    const result = await client.confirmPaymentRequest(transactionId, decision);
    const { error: linkError } = await access.supabase.rpc("update_pispi_invoice_payment_request", {
      target_organization_id: organizationId,
      target_transaction_id: transactionId,
      target_provider_status: result.status,
      target_end_to_end_id: result.endToEndId ?? null,
    });
    if (linkError) {
      return NextResponse.json({
        error: "PI-SPI a traité la décision, mais PACTORA n'a pas pu actualiser le registre de rapprochement. Actualisez la demande avant toute nouvelle action.",
        request: result,
      }, { status: 502, headers: { "Cache-Control": "private, no-store" } });
    }
    return NextResponse.json({ request: result, decision }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const status = error instanceof PispiError && error.status ? (error.status === 401 || error.status === 403 ? 422 : 502) : 422;
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "La confirmation de la demande a échoué." }, { status });
  } finally { await client.close(); }
}
