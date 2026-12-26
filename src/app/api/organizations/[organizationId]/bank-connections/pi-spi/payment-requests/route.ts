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
  const aliasPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const due = new Date(input.dueDate + "T00:00:00Z");
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  if (!Number.isSafeInteger(input.amountXof) || input.amountXof <= 0
    || !aliasPattern.test(input.payerAlias) || !aliasPattern.test(input.payeeAlias)
    || !/^\\d{4}-\\d{2}-\\d{2}$/.test(input.dueDate)
    || Number.isNaN(due.getTime()) || due.toISOString().slice(0, 10) !== input.dueDate || due <= today
    || !input.reason.trim() || input.reason.trim().length > 250
    || !input.documentNumber.trim() || input.documentNumber.trim().length > 80) {
    return NextResponse.json({ error: "Montant, alias, échéance, motif ou référence de facture invalide." }, { status: 422 });
  }
  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }
  let registeredTransactionId: string | null = null;
  try {
    const accounts = await client.listAccounts();
    const activeAccounts = accounts.filter(account => account.status === "OUVERT");
    const aliasesByAccount = await Promise.all(activeAccounts.map(account => client.listAliases(account.number, { page: 1, size: 100 })));
    const payeeAliasIsOwned = aliasesByAccount.some(aliases => aliases.some(alias => alias.key === input.payeeAlias && alias.type === "SHID"));
    if (!payeeAliasIsOwned) {
      return NextResponse.json({ error: "L'alias bénéficiaire doit être un SHID d'un compte ouvert relié à cette organisation." }, { status: 422 });
    }
    const transactionId = "PACTORA-" + randomUUID();
    registeredTransactionId = transactionId;
    const { data: linkId, error: linkError } = await access.supabase.rpc("register_pispi_invoice_payment_request", {
      target_organization_id: organizationId,
      target_transaction_id: transactionId,
      target_document_number: input.documentNumber,
      target_amount_minor: input.amountXof,
      target_payer_alias: input.payerAlias,
      target_payee_alias: input.payeeAlias,
    });
    if (linkError || !linkId) {
      return NextResponse.json({ error: "La demande ne correspond pas à une facture XOF émise avec un solde disponible, ou son montant dépasse le solde restant." }, { status: 422 });
    }
    const requestResult = await client.createInvoicePaymentRequest({
      transactionId,
      payerAlias: input.payerAlias,
      payeeAlias: input.payeeAlias,
      amountXof: input.amountXof,
      dueDate: input.dueDate,
      reason: input.reason,
      documentNumber: input.documentNumber,
    });
    const { error: linkUpdateError } = await access.supabase.rpc("update_pispi_invoice_payment_request", {
      target_organization_id: organizationId,
      target_transaction_id: transactionId,
      target_provider_status: requestResult.status,
      target_end_to_end_id: requestResult.endToEndId ?? null,
    });
    if (linkUpdateError) {
      return NextResponse.json({
        error: "PI-SPI a reçu la demande, mais PACTORA n'a pas pu actualiser son registre de rapprochement. Ne recréez pas la demande ; actualisez la liste.",
        transactionId,
      }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({
      request: requestResult,
      confirmationRequired: requestResult.status === "INITIE",
      warning: requestResult.status === "INITIE"
        ? "La demande n'est pas encore envoyée au payeur. Vérifiez son identité puis confirmez explicitement."
        : "Le participant n'a pas placé cette demande en attente de confirmation.",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (registeredTransactionId && error instanceof PispiError && error.status && error.status >= 400 && error.status < 500) {
      await access.supabase.rpc("update_pispi_invoice_payment_request", {
        target_organization_id: organizationId,
        target_transaction_id: registeredTransactionId,
        target_provider_status: "ANNULE",
        target_end_to_end_id: null,
      });
      return NextResponse.json({ error: error.message + " La réservation de la facture a été libérée ; corrigez la cause avant de réessayer." }, {
        status: error.status === 401 || error.status === 403 ? 422 : 422,
      });
    }
    if (registeredTransactionId) {
      return NextResponse.json({
        error: "La réponse du participant est incertaine. La réservation de la facture est conservée pour éviter une double demande ; actualisez les demandes PI-SPI avant toute nouvelle tentative.",
        transactionId: registeredTransactionId,
      }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
    const status = error instanceof PispiError && error.status ? (error.status === 401 || error.status === 403 ? 422 : 502) : 422;
    return NextResponse.json({ error: error instanceof PispiError ? error.message : "Création de la demande de paiement impossible." }, { status });
  } finally { await client.close(); }
}
