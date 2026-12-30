"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
type State={error?:string;success?:string;purchaseOrderId?:string};
async function db(){const s=await createSupabaseServerClient();const {data}=await s.auth.getUser();return data.user?s:null;}
function err(e:{code?:string}|null,fallback:string){return !e?null:e.code==="42501"?"Votre rôle ne permet pas cette opération.":e.code==="23514"?"L'opération ne respecte pas les règles de validation (fournisseurs, dates ou statut).":fallback;}
export async function createSupplierRfqAction(_p:State,fd:FormData):Promise<State>{
 let lines:unknown;try{lines=JSON.parse(String(fd.get("lines")??"[]"));}catch{return{error:"Les lignes de la demande sont invalides."};}
 const p=z.object({organizationId:z.string().uuid(),title:z.string().trim().min(2).max(200),description:z.string().max(3000).nullable(),currency:z.string().regex(/^[A-Z]{3}$/),deadline:z.iso.date(),supplierIds:z.array(z.string().uuid()).min(2).max(50),lines:z.array(z.object({description:z.string().trim().min(1).max(500),quantity:z.number().positive().max(1000000),procurement_item_id:z.string().uuid().nullable().optional(),unit_of_measure:z.string().trim().min(1).max(32).nullable().optional()})).min(1).max(100)}).safeParse({organizationId:fd.get("organizationId"),title:fd.get("title"),description:fd.get("description")||null,currency:fd.get("currency"),deadline:fd.get("deadline"),supplierIds:fd.getAll("supplierIds"),lines});
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les informations."};
 let s;try{s=await db();}catch{return{error:"Service indisponible."};}if(!s)return{error:"Session expirée."};
 const {data,error}=await s.rpc("create_supplier_rfq",{target_organization_id:p.data.organizationId,target_title:p.data.title,target_description:p.data.description,target_currency:p.data.currency,target_deadline:p.data.deadline,target_supplier_ids:p.data.supplierIds,target_lines:p.data.lines});
 if(error)return{error:err(error,"La demande de cotation n'a pas pu être créée.")!};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Demande de cotation créée en brouillon.",purchaseOrderId:String(data)};
}
export async function issueSupplierRfqAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),rfqId:z.string().uuid()}).safeParse({organizationId:fd.get("organizationId"),rfqId:fd.get("rfqId")});if(!p.success)return{error:"Référence RFQ invalide."};
 let s;try{s=await db();}catch{return{error:"Service indisponible."};}if(!s)return{error:"Session expirée."};
 const {error}=await s.rpc("issue_supplier_rfq",{target_organization_id:p.data.organizationId,target_rfq_id:p.data.rfqId});
 if(error)return{error:err(error,"La demande ne peut pas être émise.")!};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Demande ouverte aux offres."};
}
export async function recordSupplierQuoteAction(_p:State,fd:FormData):Promise<State>{
 let lines:unknown;try{lines=JSON.parse(String(fd.get("lines")??"[]"));}catch{return{error:"Les prix proposés sont invalides."};}
 const p=z.object({organizationId:z.string().uuid(),rfqId:z.string().uuid(),supplierId:z.string().uuid(),reference:z.string().max(100).nullable(),deliveryDays:z.coerce.number().int().min(0).max(3650).nullable(),validUntil:z.iso.date().nullable(),notes:z.string().max(3000).nullable(),lines:z.array(z.object({rfq_line_id:z.string().uuid(),unit_price_minor:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),tax_rate:z.number().min(0).max(100)})).min(1).max(100)}).safeParse({organizationId:fd.get("organizationId"),rfqId:fd.get("rfqId"),supplierId:fd.get("supplierId"),reference:fd.get("reference")||null,deliveryDays:fd.get("deliveryDays")||null,validUntil:fd.get("validUntil")||null,notes:fd.get("notes")||null,lines});
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez l'offre fournisseur."};
 let s;try{s=await db();}catch{return{error:"Service indisponible."};}if(!s)return{error:"Session expirée."};
 const {error}=await s.rpc("record_supplier_rfq_quote",{target_organization_id:p.data.organizationId,target_rfq_id:p.data.rfqId,target_supplier_contact_id:p.data.supplierId,target_quote_reference:p.data.reference,target_delivery_days:p.data.deliveryDays,target_valid_until:p.data.validUntil,target_notes:p.data.notes,target_lines:p.data.lines});
 if(error)return{error:err(error,"L'offre n'a pas pu être enregistrée.")!};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Offre enregistrée dans le comparateur."};
}
export async function awardSupplierQuoteAction(_p:State,fd:FormData):Promise<State>{
 const p=z.object({organizationId:z.string().uuid(),rfqId:z.string().uuid(),quoteId:z.string().uuid(),issueDate:z.iso.date(),expectedDate:z.iso.date().nullable(),notes:z.string().max(5000).nullable()}).superRefine((v,c)=>{if(v.expectedDate&&v.expectedDate<v.issueDate)c.addIssue({code:"custom",path:["expectedDate"],message:"La date prévue précède la date de commande."});}).safeParse({organizationId:fd.get("organizationId"),rfqId:fd.get("rfqId"),quoteId:fd.get("quoteId"),issueDate:fd.get("issueDate"),expectedDate:fd.get("expectedDate")||null,notes:fd.get("notes")||null});
 if(!p.success)return{error:p.error.issues[0]?.message??"Vérifiez les dates."};
 let s;try{s=await db();}catch{return{error:"Service indisponible."};}if(!s)return{error:"Session expirée."};
 const {data,error}=await s.rpc("award_supplier_rfq_quote",{target_organization_id:p.data.organizationId,target_rfq_id:p.data.rfqId,target_quote_id:p.data.quoteId,target_issue_date:p.data.issueDate,target_expected_date:p.data.expectedDate,target_notes:p.data.notes});
 if(error)return{error:err(error,"L'offre ne peut pas être sélectionnée.")!};
 revalidatePath("/app/"+p.data.organizationId+"/procurement");return{success:"Offre sélectionnée. Un bon de commande brouillon a été créé et reste soumis à l'approbation indépendante.",purchaseOrderId:String(data)};
}
