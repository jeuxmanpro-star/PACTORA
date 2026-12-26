import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PispiError, PispiSandboxClient } from "@/lib/pispi/client";
import { encryptPispiCredentials, validatePispiCredentials } from "@/lib/pispi/vault";

type Context = { params: Promise<{ organizationId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function authorize(organizationId: string) {
  if (!uuid.test(organizationId)) {
    return { response: NextResponse.json({ error: "Organisation introuvable." }, { status: 404 }) };
  }
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  }
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return { response: NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 }) };
  }
  return { user: auth.user, organizationId };
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("organization_bank_connections")
    .select("provider,environment,status,last_verified_at,created_at,updated_at")
    .eq("organization_id", organizationId).eq("provider", "pi_spi").maybeSingle();
  if (error) return NextResponse.json({ error: "Impossible de charger la connexion bancaire." }, { status: 500 });
  return NextResponse.json({
    connected: Boolean(data),
    connection: data ?? null,
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;

  const raw = await request.text();
  if (raw.length > 80_000) return NextResponse.json({ error: "Les certificats fournis dépassent la taille autorisée." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  let credentials;
  let encrypted;
  try {
    credentials = validatePispiCredentials(body);
    encrypted = encryptPispiCredentials(organizationId, credentials);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const configurationError = message.includes("encryption is not configured");
    return NextResponse.json({
      error: configurationError
        ? "Le coffre de secrets PI-SPI n’est pas configuré sur ce déploiement."
        : message || "Identifiants PI-SPI invalides.",
    }, { status: configurationError ? 503 : 422 });
  }

  const client = new PispiSandboxClient(credentials);
  let accounts;
  try {
    accounts = await client.listAccounts();
  } catch (error) {
    const status = error instanceof PispiError && error.status === 401 ? 422 : 502;
    return NextResponse.json({
      error: status === 422
        ? "Le participant PI-SPI a refusé les identifiants ou certificats fournis."
        : "Impossible de vérifier la connexion PI-SPI. Réessayez ultérieurement.",
    }, { status });
  } finally {
    await client.close();
  }

  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("organization_bank_connections").upsert({
    organization_id: organizationId,
    provider: "pi_spi",
    environment: "sandbox",
    ...encrypted,
    status: "connected",
    last_verified_at: new Date().toISOString(),
    created_by: access.user.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "organization_id,provider" });
  if (error) return NextResponse.json({ error: "La connexion a été vérifiée mais son enregistrement a échoué." }, { status: 500 });

  return NextResponse.json({
    connected: true,
    environment: "sandbox",
    accounts: accounts.map(account => ({
      number: account.number,
      type: account.type,
      status: account.status,
    })),
  }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  const admin = createSupabaseAdminClient();
  const { error } = await admin.from("organization_bank_connections")
    .delete().eq("organization_id", organizationId).eq("provider", "pi_spi");
  if (error) return NextResponse.json({ error: "La déconnexion PI-SPI a échoué." }, { status: 500 });
  return NextResponse.json({ connected: false }, { headers: { "Cache-Control": "no-store" } });
}
