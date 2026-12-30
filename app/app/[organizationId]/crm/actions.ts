"use server";
import {revalidatePath} from "next/cache";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {isValidCrmAmountMinor} from "@/lib/crm-pipeline-math";

const read=(f:FormData,k:string,max=500)=>String(f.get(k)??"").trim().slice(0,max);
async function access(orgId:string){
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)throw new Error("Votre session a expiré.");
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",orgId).eq("user_id",user.id).maybeSingle();
 if(m?.status!=="active"||!["owner","admin","manager"].includes(m.role))throw new Error("Accès réservé aux responsables.");
 return {supabase,user};
}
const stages=["lead","qualified","proposal","negotiation","won","lost"];
export async function createOpportunity(formData:FormData){
 const org=read(formData,"organizationId",64),contact=read(formData,"contactId",64),title=read(formData,"title",180),currency=read(formData,"currency",3).toUpperCase();
 const amount=read(formData,"amountMinor",24),probability=Number(read(formData,"probability",3)||10),stage=read(formData,"stage",20);
 if(title.length<2||!isValidCrmAmountMinor(amount)||!/^([A-Z]{3})$/.test(currency)||!Number.isInteger(probability)||probability<0||probability>100||!stages.includes(stage))throw new Error("Vérifiez les informations de l'opportunité.");
 const {supabase,user}=await access(org);
 const {data:c}=await supabase.from("business_contacts").select("id").eq("id",contact).eq("organization_id",org).is("archived_at",null).maybeSingle();if(!c)throw new Error("Contact introuvable.");
 const {error}=await supabase.from("crm_opportunities").insert({organization_id:org,contact_id:contact,title,description:read(formData,"description",5000)||null,stage,amount_minor:amount,currency_code:currency,probability,expected_close_date:read(formData,"expectedCloseDate",10)||null,source:read(formData,"source",120)||null,created_by:user.id,owner_id:user.id,closed_at:["won","lost"].includes(stage)?new Date().toISOString():null});
 if(error)throw new Error("Impossible d'enregistrer l'opportunité : "+error.message);
 revalidatePath(`/app/${org}/crm`);
}
export async function moveOpportunity(formData:FormData){
 const org=read(formData,"organizationId",64),id=read(formData,"opportunityId",64),stage=read(formData,"stage",20);
 if(!stages.includes(stage))throw new Error("Étape commerciale invalide.");
 const {supabase}=await access(org);
 const {error}=await supabase.from("crm_opportunities").update({stage,closed_at:["won","lost"].includes(stage)?new Date().toISOString():null}).eq("id",id).eq("organization_id",org);
 if(error)throw new Error("Mise à jour impossible : "+error.message);
 revalidatePath(`/app/${org}/crm`);
}
export async function createCrmActivity(formData:FormData){
 const org=read(formData,"organizationId",64),contact=read(formData,"contactId",64),opportunity=read(formData,"opportunityId",64),title=read(formData,"title",180),type=read(formData,"activityType",20);
 if(title.length<2||!["call","meeting","note","task","email","whatsapp","other"].includes(type)||(!contact&&!opportunity))throw new Error("Activité invalide.");
 const {supabase,user}=await access(org);
 const {error}=await supabase.from("crm_activities").insert({organization_id:org,contact_id:contact||null,opportunity_id:opportunity||null,activity_type:type,title,details:read(formData,"details",5000)||null,due_at:read(formData,"dueAt",32)||null,created_by:user.id,assigned_to:user.id});
 if(error)throw new Error("Impossible d'enregistrer l'activité : "+error.message);
 revalidatePath(`/app/${org}/crm`);
}
export async function completeCrmActivity(formData:FormData){
 const org=read(formData,"organizationId",64),id=read(formData,"activityId",64);
 const {supabase}=await access(org);
 const {error}=await supabase.from("crm_activities").update({completed_at:new Date().toISOString()}).eq("id",id).eq("organization_id",org).is("completed_at",null);
 if(error)throw new Error("Impossible de clôturer cette activité.");
 revalidatePath(`/app/${org}/crm`);
}
