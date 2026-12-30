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

  const { data: link, error: linkReadError } = await access.supabase
    .from("pispi_invoice_payment_requests")
    .select("transaction_id,sales_document_id,requested_amount_minor,currency,payer_alias,payee_alias,end_to_end_id,status,provider_status,sales_payment_id")
    .eq("organization_id", organizationId)
    .eq("transaction_id", transactionId)
    .maybeSingle();
  if (linkReadError) return NextResponse.json({ error: "Registre de rapprochement indisponible." }, { status: 503 });
  if (!link) return NextResponse.json({ error: "Cette demande PI-SPI n'est pas liée à une facture PACTORA. Seules les demandes créées depuis une facture peuvent être rapprochées automatiquement." }, { status: 404 });
  if (link.sales_payment_id) {
    const { data: receipt } = await access.supabase.from("payment_receipts")
      .select("id,receipt_number")
      .eq("organization_id", organizationId)
      .eq("sales_payment_id", link.sales_payment_id)
      .maybeSingle();
    return NextResponse.json({
      transactionId,
      status: "IRREVOCABLE",
      alreadyRecorded: true,
      salesPaymentId: link.sales_payment_id,
      receiptId: receipt?.id ?? null,
      receiptNumber: receipt?.receipt_number ?? null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  }

  let client;
  try { client = await createOrganizationPispiClient(access.supabase, organizationId); }
  catch { return NextResponse.json({ error: "Connexion PI-SPI indisponible." }, { status: 503 }); }

  try {
    // Resolve the provider request server-side and compare it to the immutable invoice link.
    const paymentRequest = await client.getPaymentRequest(transactionId);
    if (paymentRequest.status === "REJETE" || paymentRequest.status === "ANNULE") {
      const { error: finalRequestError } = await access.supabase.rpc("update_pispi_invoice_payment_request", {
        target_organization_id: organizationId,
        target_transaction_id: transactionId,
        target_provider_status: paymentRequest.status,
        target_end_to_end_id: paymentRequest.endToEndId ?? null,
      });
      if (finalRequestError) return NextResponse.json({ error: "Le statut final de la demande n'a pas pu être enregistré." }, { status: 502 });
      return NextResponse.json({ transactionId, status: paymentRequest.status, requestStatus: paymentRequest.status, salesPaymentId: null }, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    if (!["ENVOYE", "IRREVOCABLE"].includes(paymentRequest.status)) {
      return NextResponse.json({
        error: "La demande PI-SPI n'a pas encore été envoyée au payeur. Confirmez-la avant de vérifier un règlement.",
        requestStatus: paymentRequest.status,
      }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }
    const { data: invoice } = await access.supabase.from("sales_documents")
      .select("document_number,document_type,currency")
      .eq("id", link.sales_document_id)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!invoice || invoice.document_type !== "invoice" || invoice.currency !== link.currency
      || paymentRequest.documentNumber !== invoice.document_number
      || paymentRequest.amountXof !== String(link.requested_amount_minor)
      || paymentRequest.payerAlias !== link.payer_alias
      || paymentRequest.payeeAlias !== link.payee_alias) {
      return NextResponse.json({ error: "Les données de la demande PI-SPI ne correspondent pas à la facture enregistrée. Aucun paiement n'a été comptabilisé." }, { status: 409 });
    }
    if (!paymentRequest.endToEndId) {
      return NextResponse.json({
        error: "PI-SPI n'a pas encore communiqué l'identifiant de bout en bout. Actualisez la demande plus tard.",
        requestStatus: paymentRequest.status,
      }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
    }
    if (link.end_to_end_id && link.end_to_end_id !== paymentRequest.endToEndId) {
      return NextResponse.json({ error: "L'identifiant de bout en bout diffère du registre PACTORA. Aucun paiement n'a été comptabilisé." }, { status: 409 });
    }

    const verification = await client.verifyReceivedPayment(paymentRequest.endToEndId);
    const { error: stateError } = await access.supabase.rpc("update_pispi_invoice_payment_request", {
      target_organization_id: organizationId,
      target_transaction_id: transactionId,
      target_provider_status: verification.status,
      target_end_to_end_id: verification.endToEndId,
    });
    if (stateError) return NextResponse.json({ error: "Statut vérifié, mais son enregistrement dans PACTORA a échoué. Réessayez la vérification." }, { status: 502 });

    let salesPaymentId: string | null = null;
    if (verification.status === "IRREVOCABLE") {
      const { data: recordedId, error: recordError } = await access.supabase.rpc("record_pispi_invoice_payment", {
        target_organization_id: organizationId,
        target_transaction_id: transactionId,
        target_end_to_end_id: verification.endToEndId,
        target_verified_status: verification.status,
      });
      if (recordError || !recordedId) {
        return NextResponse.json({
          error: "Le paiement est irrévocable chez PI-SPI, mais PACTORA n'a pas pu le rapprocher. La facture n'a pas été déclarée réglée ; vérifiez le solde et réessayez.",
          status: verification.status,
        }, { status: 409, headers: { "Cache-Control": "private, no-store" } });
      }
      salesPaymentId = recordedId as string;
    }
    const { data: receipt } = salesPaymentId
      ? await access.supabase.from("payment_receipts").select("id,receipt_number")
        .eq("organization_id", organizationId).eq("sales_payment_id", salesPaymentId).maybeSingle()
      : { data: null };
    return NextResponse.json({
      transactionId,
      endToEndId: verification.endToEndId,
      status: verification.status,
      requestStatus: paymentRequest.status,
      salesPaymentId,
      receiptId: receipt?.id ?? null,
      receiptNumber: receipt?.receipt_number ?? null,
      alreadyRecorded: false,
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
