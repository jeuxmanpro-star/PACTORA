"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type State={error?:string;success?:string};
const schema=z.object({
 organizationId:z.string().uuid(),supplierContactId:z.string().uuid(),
 category:z.string().trim().max(100).nullable(),website:z.string().trim().max(300).url().nullable(),
 contactPerson:z.string().trim().max(180).nullable(),paymentTerms:z.string().trim().max(500).nullable(),
 preferredCurrency:z.string().regex(/^[A-Z]{3}$/).nullable(),
 deliveryZones:z.array(z.string().trim().min(2).max(100)).max(50),
 certifications:z.array(z.string().trim().min(2).max(100)).max(50),
 internalNotes:z.string().max(3000).nullable()
});
export async function saveSupplierProfileAction(_previous:State,fd:FormData):Promise<State>{
 const parseList=(key:string)=>String(fd.get(key)||"").split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);
 const parsed=schema.safeParse({
  organizationId:fd.get("organizationId"),supplierContactId:fd.get("supplierContactId"),
  category:fd.get("category")||null,website:fd.get("website")||null,contactPerson:fd.get("contactPerson")||null,
  paymentTerms:fd.get("paymentTerms")||null,preferredCurrency:fd.get("preferredCurrency")||null,
  deliveryZones:parseList("deliveryZones"),certifications:parseList("certifications"),internalNotes:fd.get("internalNotes")||null
 });
 if(!parsed.success)return{error:parsed.error.issues[0]?.message??"Vérifiez le dossier fournisseur."};
 let db;try{db=await createSupabaseServerClient();}catch{return{error:"Service indisponible."};}
 const {data:user}=await db.auth.getUser();if(!user.user)return{error:"Session expirée."};
 const d=parsed.data;
 const {error}=await db.from("supplier_profiles").upsert({
  organization_id:d.organizationId,supplier_contact_id:d.supplierContactId,category:d.category,
  website:d.website,contact_person:d.contactPerson,payment_terms:d.paymentTerms,preferred_currency:d.preferredCurrency,
  delivery_zones:d.deliveryZones,certifications:d.certifications,internal_notes:d.internalNotes,
  updated_by:user.user.id,created_by:user.user.id
 },{onConflict:"supplier_contact_id"});
 if(error)return{error:error.code==="42501"?"Votre rôle ne permet pas de gérer ce dossier fournisseur.":"Le dossier fournisseur n'a pas pu être enregistré."};
 revalidatePath("/app/"+d.organizationId+"/procurement");return{success:"Dossier fournisseur enregistré."};
}
const reviewSchema=z.object({organizationId:z.string().uuid(),supplierContactId:z.string().uuid(),status:z.enum(["pending","approved","on_hold"])});
export async function reviewSupplierProfileAction(_previous:State,fd:FormData):Promise<State>{
 const p=reviewSchema.safeParse({organizationId:fd.get("organizationId"),supplierContactId:fd.get("supplierContactId"),status:fd.get("status")});
 if(!p.success)return{error:"Statut de validation invalide."};
 let db;try{db=await createSupabaseServerClient();}catch{return{error:"Service indisponible."};}
 const {data:user}=await db.auth.getUser();if(!user.user)return{error:"Session expirée."};
 const {error}=await db.from("supplier_profiles").update({status:p.data.status,reviewed_by:user.user.id,reviewed_at:new Date().toISOString(),updated_by:user.user.id})
 .eq("organization_id",p.data.organizationId).eq("supplier_contact_id",p.data.supplierContactId);
 if(error)return{error:error.code==="42501"?"Seul un responsable peut valider un fournisseur.":"Le statut n'a pas pu être modifié."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Statut fournisseur mis à jour."};
}
