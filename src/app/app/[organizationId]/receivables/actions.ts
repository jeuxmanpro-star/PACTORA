"use server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { calculateNetReceivableOutstanding } from "@/lib/commercial";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isCalendarDate(value: string): boolean {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
 const date = new Date(value + "T00:00:00.000Z");
 return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function authorize(organizationId:string) {
 if (!UUID_PATTERN.test(organizationId)) throw new Error("Organisation invalide.");
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user) throw new Error("Authentification requise.");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role)) throw new Error("Accès refusé.");
 return {supabase,user};
}

/**
 * FormData is user-controlled. Re-resolve the target invoice under the
 * authenticated tenant and calculate its current net balance on the server;
 * UI max attributes and hidden organization/document IDs are not authorization.
 */
async function requireOpenInvoice(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, organizationId: string, documentId: string): Promise<bigint> {
 if (!UUID_PATTERN.test(documentId)) throw new Error("Facture invalide.");
 const { data: invoice, error: invoiceError } = await supabase.from("sales_documents")
  .select("id,total_minor,currency,status,document_type")
  .eq("organization_id", organizationId).eq("id", documentId)
  .eq("document_type", "invoice")
  .in("status", ["sent", "accepted", "partially_paid", "overdue"])
  .maybeSingle();
 if (invoiceError || !invoice) throw new Error("Facture introuvable ou non accessible dans cette organisation.");

 const [{ data: payments, error: paymentsError }, { data: credits, error: creditsError }, { data: refunds, error: refundsError }] = await Promise.all([
  supabase.from("sales_payments").select("amount_minor").eq("organization_id", organizationId).eq("sales_document_id", documentId),
  supabase.from("sales_documents").select("total_minor").eq("organization_id", organizationId).eq("credited_invoice_id", documentId).eq("document_type", "credit_note").eq("status", "sent"),
  supabase.from("sales_refunds").select("amount_minor").eq("organization_id", organizationId).eq("sales_document_id", documentId),
 ]);
 if (paymentsError || creditsError || refundsError) throw new Error("Impossible de vérifier le solde actuel de la facture.");
 const sum = (rows: Array<{ amount_minor?: number | string; total_minor?: number | string }> | null) =>
  (rows ?? []).reduce((total, row) => total + BigInt(String(row.amount_minor ?? row.total_minor ?? 0)), 0n);
 const outstanding = calculateNetReceivableOutstanding({
  invoiceMinor: BigInt(String(invoice.total_minor)),
  paidMinor: sum(payments),
  creditedMinor: sum(credits),
  refundedMinor: sum(refunds),
 });
 if (outstanding <= 0n) throw new Error("Cette facture ne présente plus de solde à suivre.");
 return outstanding;
}

export async function recordPromise(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const promiseDate=String(formData.get("promiseDate")||"");
 const amount=String(formData.get("amountMinor")||"");
 const reason=String(formData.get("reason")||"").trim();
 if(!isCalendarDate(promiseDate)||!/^\d{1,16}$/.test(amount)||BigInt(amount)<=0n||reason.length>2000) throw new Error("Promesse de paiement invalide.");
 const {supabase,user}=await authorize(organizationId);
 const outstanding = await requireOpenInvoice(supabase, organizationId, documentId);
 if (BigInt(amount) > outstanding) throw new Error("Le montant promis dépasse le solde dû actuel.");
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"promise",promise_date:promiseDate,promise_amount_minor:amount,reason:reason||null,created_by:user.id});
 if(error) throw new Error("Impossible d'enregistrer la promesse de paiement.");
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function recordDispute(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const reason=String(formData.get("reason")||"").trim();
 if(reason.length<3||reason.length>2000) throw new Error("Précisez le motif du litige.");
 const {supabase,user}=await authorize(organizationId);
 await requireOpenInvoice(supabase, organizationId, documentId);
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"dispute",reason,created_by:user.id});
 if(error) throw new Error("Impossible d'enregistrer le litige.");
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function resolveFollowup(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const followupId=String(formData.get("followupId")||"");
 if (!UUID_PATTERN.test(followupId)) throw new Error("Suivi invalide.");
 const {supabase}=await authorize(organizationId);
 const {data,error}=await supabase.from("receivable_followups").update({resolved_at:new Date().toISOString()}).eq("id",followupId).eq("organization_id",organizationId).is("resolved_at",null).select("id").maybeSingle();
 if(error) throw new Error("Impossible de clôturer ce suivi.");
 if(!data) throw new Error("Ce suivi est déjà clôturé ou n'est pas accessible.");
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function recordReminder(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const channel=String(formData.get("channel")||"email");
 if(!["email","phone","whatsapp","letter","in_person"].includes(channel)) throw new Error("Canal invalide.");
 const {supabase,user}=await authorize(organizationId);
 await requireOpenInvoice(supabase, organizationId, documentId);
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"reminder",channel,created_by:user.id});
 if(error) throw new Error("Impossible d'enregistrer la relance.");
 revalidatePath(`/app/${organizationId}/receivables`);
}
