import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string }> };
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

export async function GET(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  const url = new URL(request.url);
  const page = url.searchParams.has("page") ? Number(url.searchParams.get("page")) : 1;
  const size = url.searchParams.has("size") ? Number(url.searchParams.get("size")) : 20;
  if (!Number.isInteger(page) || page < 1 || page > 10_000 || !Number.isInteger(size) || size < 1 || size > 100) {
    return NextResponse.json({ error: "Pagination invalide." }, { status: 422 });
  }
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  try {
    const requests = await client.listPaymentRequests({ page, size, status: url.searchParams.get("status") ?? undefined });
    return NextResponse.json({ requests }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "Lecture des demandes impossible." }, { status: error instanceof PispiError && error.status ? 502 : 422 });
  } finally { await client.close(); }
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const access = await authorize(organizationId);
  if ("response" in access) return access.response;
  const raw = await request.text();
  if (raw.length > 8_000) return NextResponse.json({ error: "Demande trop volumineuse." }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
  if (typeof input.payerAlias !== "string" || typeof input.payeeAlias !== "string"
    || typeof input.amountXof !== "number" || typeof input.dueDate !== "string"
    || typeof input.reason !== "string" || typeof input.documentNumber !== "string") {
    return NextResponse.json({ error: "Les informations de la demande de paiement sont incomplètes." }, { status: 422 });
  }
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  try {
    const accounts = await client.listAccounts();
    const activeAccounts = accounts.filter(account => account.status === "OUVERT");
    const aliasesByAccount = await Promise.all(activeAccounts.map(account => client.listAliases(account.number, { page: 1, size: 100 })));
    const payeeAliasIsOwned = aliasesByAccount.some(aliases => aliases.some(alias => alias.key === input.payeeAlias && alias.type === "SHID"));
    if (!payeeAliasIsOwned) {
      return NextResponse.json({ error: "L'alias bénéficiaire doit être un SHID d'un compte ouvert relié à cette organisation." }, { status: 422 });
    }
    const requestResult = await client.createInvoicePaymentRequest({
      transactionId: "PACTORA-" + randomUUID(),
      payerAlias: input.payerAlias,
      payeeAlias: input.payeeAlias,
      amountXof: input.amountXof,
      dueDate: input.dueDate,
      reason: input.reason,
      documentNumber: input.documentNumber,
    });
    return NextResponse.json({
      request: requestResult,
      confirmationRequired: requestResult.status === "INITIE",
      warning: requestResult.status === "INITIE"
        ? "La demande n'est pas encore envoyée au payeur. Vérifiez son identité puis confirmez explicitement."
        : "Le participant n'a pas placé cette demande en attente de confirmation.",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const status = error instanceof PispiError && error.status ? (error.status === 401 || error.status === 403 ? 422 : 502) : 422;
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "Création de la demande de paiement impossible." }, { status });
  } finally { await client.close(); }
}
