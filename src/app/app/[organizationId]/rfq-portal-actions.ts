"use server";
import {createHash} from "node:crypto";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";

type Link={supplier_contact_id:string;supplier_name:string;token:string};
type State={error?:string;success?:string;links?:Link[];revokedCount?:number};
async function managerClient(){const db=await createSupabaseServerClient();const {data}=await db.auth.getUser();return data.user?db:null;}

export async function createSupplierRfqPortalLinksAction(_previous:State,formData:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),rfqId:z.string().uuid(),validDays:z.coerce.number().int().min(1).max(30)}).safeParse({
  organizationId:formData.get("organizationId"),rfqId:formData.get("rfqId"),validDays:formData.get("validDays")??14
 });
 if(!p.success)return{error:"Durée du lien invalide."};
 let db;try{db=await managerClient();}catch{return{error:"Service indisponible."};}
 if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("create_supplier_rfq_portal_links",{
  target_organization_id:p.data.organizationId,target_rfq_id:p.data.rfqId,target_valid_days:p.data.validDays
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut créer les invitations.":error.code==="23514"?"La consultation doit être ouverte et dans ses délais.":"Les liens fournisseurs n'ont pas pu être créés."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:"Liens sécurisés générés. Copiez chaque lien et transmettez-le au fournisseur correspondant.",links:(data??[]) as Link[]};
}

export async function revokeSupplierRfqPortalLinksAction(_previous:State,formData:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),rfqId:z.string().uuid()}).safeParse({
  organizationId:formData.get("organizationId"),rfqId:formData.get("rfqId")
 });
 if(!p.success)return{error:"Référence de consultation invalide."};
 let db;try{db=await managerClient();}catch{return{error:"Service indisponible."};}
 if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("revoke_supplier_rfq_portal_links",{
  target_organization_id:p.data.organizationId,target_rfq_id:p.data.rfqId
 });
 if(error)return{error:error.code==="42501"?"Seul un responsable peut révoquer les liens.":"La révocation n'a pas abouti."};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");
 return{success:Number(data)>0?"Tous les liens actifs ont été révoqués.":"Aucun lien actif à révoquer.",revokedCount:Number(data)};
}

type QuoteState={error?:string;success?:string};
export async function submitSupplierRfqPortalQuoteAction(_previous:QuoteState,formData:FormData):Promise<QuoteState>{
 let lines:unknown;try{lines=JSON.parse(String(formData.get("lines")??"[]"));}catch{return{error:"Les lignes de prix sont invalides."};}
 const p=z.object({
  token:z.string().regex(/^[0-9a-f]{64}$/),reference:z.string().trim().max(100).nullable(),
  deliveryDays:z.number().int().min(0).max(3650).nullable(),
  validUntil:z.union([z.iso.date(),z.literal("")]).nullable(),notes:z.string().max(3000).nullable(),
  lines:z.array(z.object({rfq_line_id:z.string().uuid(),unit_price_minor:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),tax_rate:z.number().min(0).max(100)})).min(1).max(100)
 }).safeParse({
  token:formData.get("token"),reference:formData.get("reference")||null,
  deliveryDays:formData.get("deliveryDays")?Number(formData.get("deliveryDays")):null,validUntil:formData.get("validUntil")||null,
  notes:formData.get("notes")||null,lines
 });
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les informations de votre devis."};
 try{
  const hash=createHash("sha256").update(p.data.token,"utf8").digest("hex");
  const admin=createSupabaseAdminClient();
  const {error}=await admin.rpc("submit_supplier_rfq_quote_portal",{
   target_token_hash:hash,target_quote_reference:p.data.reference,target_delivery_days:p.data.deliveryDays,
   target_valid_until:p.data.validUntil||null,target_notes:p.data.notes,target_lines:p.data.lines
  });
  if(error)return{error:error.code==="42501"?"Ce lien est invalide, expiré ou révoqué.":error.code==="23505"?"Une offre a déjà été déposée avec ce lien.":error.code==="23514"?"Votre offre doit chiffrer chaque ligne demandée et respecter les conditions de la consultation.":"Votre offre n'a pas pu être transmise."};
  return{success:"Votre offre a été transmise à l'organisation. Merci pour votre réponse."};
 }catch{return{error:"Service temporairement indisponible. Réessayez plus tard."};}
}
