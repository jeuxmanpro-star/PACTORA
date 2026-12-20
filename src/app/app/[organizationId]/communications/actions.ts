"use server";
import {revalidatePath} from "next/cache";
import {createSupabaseServerClient} from "@/lib/supabase/server";

async function context(organizationId:string){
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)throw new Error("Authentification requise.");
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(m?.status!=="active"||!["owner","admin","manager"].includes(m.role))throw new Error("Accès réservé aux responsables.");
 return {supabase,user};
}
const clean=(v:FormDataEntryValue|null,max:number)=>String(v??"").trim().slice(0,max);
function safeEmail(v:string){return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)}
function htmlEscape(s:string){return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!))}
export async function sendCustomerEmail(formData:FormData){
 const organizationId=clean(formData.get("organizationId"),64),contactId=clean(formData.get("contactId"),64);
 const to=clean(formData.get("to"),320),subject=clean(formData.get("subject"),240),body=clean(formData.get("body"),20000);
 if(!safeEmail(to)||subject.length<2||body.length<1)throw new Error("Destinataire, objet ou message invalide.");
 const {supabase,user}=await context(organizationId);
 if(contactId){const {data:c}=await supabase.from("business_contacts").select("id").eq("id",contactId).eq("organization_id",organizationId).maybeSingle();if(!c)throw new Error("Contact introuvable dans cette organisation.");}
 const {data:log,error:insertError}=await supabase.from("customer_messages").insert({organization_id:organizationId,contact_id:contactId||null,channel:"email",direction:"outbound",recipient:to,subject,body,status:"queued",provider:"resend",sent_by:user.id}).select("id").single();
 if(insertError||!log)throw new Error("Impossible d'enregistrer le message : "+(insertError?.message??"erreur inconnue"));
 const key=process.env.RESEND_API_KEY,from=process.env.EMAIL_FROM;
 if(!key||!from){
  await supabase.from("customer_messages").update({status:"failed",error_message:"Configuration manquante : RESEND_API_KEY et EMAIL_FROM."}).eq("id",log.id).eq("organization_id",organizationId);
  revalidatePath(`/app/${organizationId}/communications`);
  throw new Error("E-mail non envoyé : configurez RESEND_API_KEY et EMAIL_FROM dans l'environnement du déploiement.");
 }
 try{
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{"Authorization":`Bearer ${key}`,"Content-Type":"application/json"},body:JSON.stringify({from,to:[to],subject,html:`<div style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.65">${htmlEscape(body).split(String.fromCharCode(10)).join("<br>")}</div>`})});
  const result=await response.json();
  if(!response.ok)throw new Error(String(result?.message??result?.name??"Erreur du fournisseur").slice(0,900));
  await supabase.from("customer_messages").update({status:"sent",provider_message_id:result.id??null,sent_at:new Date().toISOString()}).eq("id",log.id).eq("organization_id",organizationId);
 }catch(e){
  const message=e instanceof Error?e.message:"Erreur d'envoi inconnue";
  await supabase.from("customer_messages").update({status:"failed",error_message:message.slice(0,1000)}).eq("id",log.id).eq("organization_id",organizationId);
  revalidatePath(`/app/${organizationId}/communications`);
  throw new Error("Échec de l'envoi : "+message);
 }
 revalidatePath(`/app/${organizationId}/communications`);
}
export async function saveCommunicationTemplate(formData:FormData){
 const organizationId=clean(formData.get("organizationId"),64),name=clean(formData.get("name"),100),channel=clean(formData.get("channel"),20),subject=clean(formData.get("subject"),240),body=clean(formData.get("body"),10000);
 if(name.length<2||!["email","whatsapp"].includes(channel)||body.length<1)throw new Error("Modèle invalide.");
 const {supabase,user}=await context(organizationId);
 const {error}=await supabase.from("communication_templates").insert({organization_id:organizationId,name,channel,subject:subject||null,body,created_by:user.id});
 if(error)throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/communications`);
}
export async function deleteCommunicationTemplate(formData:FormData){
 const organizationId=clean(formData.get("organizationId"),64),templateId=clean(formData.get("templateId"),64);
 const {supabase}=await context(organizationId);
 const {error}=await supabase.from("communication_templates").delete().eq("id",templateId).eq("organization_id",organizationId);
 if(error)throw new Error(error.message);
 revalidatePath(`/app/${organizationId}/communications`);
}
