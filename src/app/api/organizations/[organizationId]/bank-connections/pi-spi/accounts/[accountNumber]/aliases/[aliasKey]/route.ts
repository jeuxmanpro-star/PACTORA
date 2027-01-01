import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string; accountNumber: string; aliasKey: string }> };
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

export async function DELETE(_request: Request, { params }: Context) {
  const { organizationId, accountNumber, aliasKey } = await params;
  if (!/^[A-Za-z0-9-]{4,64}$/.test(accountNumber) || !/^[A-Za-z0-9+@._:-]{1,128}$/.test(aliasKey)) {
    return NextResponse.json({ error: "Compte ou alias invalide." }, { status: 422 });
  }
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  try {
    const accounts = await client.listAccounts();
    if (!accounts.some(account => account.number === accountNumber)) {
      return NextResponse.json({ error: "Ce compte n'appartient pas à la connexion PI-SPI de cette organisation." }, { status: 404 });
    }
    await client.deleteAlias(accountNumber, aliasKey);
    return new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "Suppression de l'alias impossible." }, { status: error instanceof PispiError && error.status ? 502 : 422 });
  } finally { await client.close(); }
}
