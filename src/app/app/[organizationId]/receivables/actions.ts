"use server";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";

async function authorize(organizationId:string) {
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user) throw new Error("Authentification requise.");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role)) throw new Error("Accès refusé.");
 return {supabase,user};
}
export async function recordPromise(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const promiseDate=String(formData.get("promiseDate")||"");
 const amount=String(formData.get("amountMinor")||"");
 const reason=String(formData.get("reason")||"").trim();
 if(!/^\d{4}-\d{2}-\d{2}$/.test(promiseDate)||!/^\d+$/.test(amount)||BigInt(amount)<=0n) throw new Error("Promesse de paiement invalide.");
 const {supabase,user}=await authorize(organizationId);
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"promise",promise_date:promiseDate,promise_amount_minor:amount,reason:reason||null,created_by:user.id});
 if(error) throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function recordDispute(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const reason=String(formData.get("reason")||"").trim();
 if(reason.length<3||reason.length>2000) throw new Error("Précisez le motif du litige.");
 const {supabase,user}=await authorize(organizationId);
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"dispute",reason,created_by:user.id});
 if(error) throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function resolveFollowup(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const followupId=String(formData.get("followupId")||"");
 const {supabase}=await authorize(organizationId);
 const {error}=await supabase.from("receivable_followups").update({resolved_at:new Date().toISOString()}).eq("id",followupId).eq("organization_id",organizationId).is("resolved_at",null);
 if(error) throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/receivables`);
}
export async function recordReminder(formData:FormData) {
 const organizationId=String(formData.get("organizationId")||"");
 const documentId=String(formData.get("documentId")||"");
 const channel=String(formData.get("channel")||"email");
 if(!["email","phone","whatsapp","letter","in_person"].includes(channel)) throw new Error("Canal invalide.");
 const {supabase,user}=await authorize(organizationId);
 const {error}=await supabase.from("receivable_followups").insert({organization_id:organizationId,sales_document_id:documentId,followup_type:"reminder",channel,created_by:user.id});
 if(error) throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/receivables`);
}
