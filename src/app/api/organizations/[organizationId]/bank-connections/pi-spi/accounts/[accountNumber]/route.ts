import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string; accountNumber: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const accountNumberPattern = /^[A-Za-z0-9-]{4,64}$/;

export async function GET(_request: Request, { params }: Context) {
  const { organizationId, accountNumber } = await params;
  if (!uuid.test(organizationId) || !accountNumberPattern.test(accountNumber)) {
    return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
  }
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
    return NextResponse.json({ error: missing ? error.message : "Connexion PI-SPI indisponible." }, { status: missing ? 404 : 503 });
  }
  try {
    const accounts = await client.listAccounts();
    if (!accounts.some(account => account.number === accountNumber)) {
      return NextResponse.json({ error: "Ce compte n'appartient pas à la connexion PI-SPI de cette organisation." }, { status: 404 });
    }
    const account = await client.getAccount(accountNumber);
    return NextResponse.json({
      account: {
        number: account.number,
        type: account.type,
        status: account.status,
        balance: account.balance ?? null,
        currency: "XOF",
      },
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "La lecture du solde PI-SPI a échoué." }, { status: 502 });
  } finally {
    await client.close();
  }
}
