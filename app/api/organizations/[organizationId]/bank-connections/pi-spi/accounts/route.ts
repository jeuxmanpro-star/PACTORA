import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 });
  }

  let client;
  try {
    client = await createOrganizationPispiClient(supabase, organizationId);
  } catch (error) {
    const missing = error instanceof PispiError && error.message.includes("n'est enregistrée");
    return NextResponse.json({ error: missing ? error.message : "Impossible de préparer la connexion PI-SPI." }, { status: missing ? 404 : 503 });
  }
  try {
    const accounts = await client.listAccounts();
    return NextResponse.json({
      accounts: accounts.map(account => ({ number: account.number, type: account.type, status: account.status })),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "La lecture des comptes PI-SPI a échoué." }, { status: 502 });
  } finally {
    await client.close();
  }
}
