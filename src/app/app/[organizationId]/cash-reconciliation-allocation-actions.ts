"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
async function context(organizationId:string){
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();if(!auth.user)return null;
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))return null;return supabase;
}
export type ReconciliationAllocationActionState={error?:string;success?:string};
export async function allocateReconciliationMovementAction(_previous:ReconciliationAllocationActionState,formData:FormData):Promise<ReconciliationAllocationActionState>{
 const p=z.object({organizationId:z.string().uuid(),lineId:z.string().uuid(),movementKey:z.string().min(3).max(220),amountMinor:z.string().regex(/^[1-9][0-9]{0,18}$/)}).safeParse(Object.fromEntries(formData));if(!p.success)return {error:"Sélectionnez un mouvement et un montant valides."};
 const [sourceType,movementId]=p.data.movementKey.split("|");if(!["sales_payment","sales_refund","expense_payment","cash_transfer","supplier_credit_note_cash_refund"].includes(sourceType)||!z.string().uuid().safeParse(movementId).success)return {error:"Mouvement invalide."};
 let supabase;try{supabase=await context(p.data.organizationId);}catch{return {error:"Service indisponible."};}if(!supabase)return {error:"Accès responsable requis."};
 const {error}=await supabase.rpc("allocate_cash_reconciliation_movement",{target_organization_id:p.data.organizationId,target_line_id:p.data.lineId,target_source_type:sourceType,target_movement_id:movementId,target_amount_minor:p.data.amountMinor});
 if(error)return {error:error.code==="23505"?"Cette écriture est déjà affectée à cette ligne.":error.code==="55000"?"Cette session est clôturée.":"Affectation refusée : vérifiez les montants restants, le compte, la date, le sens et la devise."};
 revalidatePath(`/app/${p.data.organizationId}/cash/reconciliation`);return {success:"Montant affecté ; les reliquats ont été recalculés."};
}
export async function removeReconciliationAllocationAction(_previous:ReconciliationAllocationActionState,formData:FormData):Promise<ReconciliationAllocationActionState>{
 const p=z.object({organizationId:z.string().uuid(),allocationId:z.string().uuid()}).safeParse(Object.fromEntries(formData));if(!p.success)return {error:"Référence invalide."};
 let supabase;try{supabase=await context(p.data.organizationId);}catch{return {error:"Service indisponible."};}if(!supabase)return {error:"Accès responsable requis."};
 const {error}=await supabase.rpc("remove_cash_reconciliation_allocation",{target_organization_id:p.data.organizationId,target_allocation_id:p.data.allocationId});
 if(error)return {error:error.code==="55000"?"Une session clôturée est immuable.":"Impossible de retirer cette affectation."};
 revalidatePath(`/app/${p.data.organizationId}/cash/reconciliation`);return {success:"Affectation retirée ; le montant est de nouveau disponible."};
}

export async function recordBankFeeFromReconciliationLineAction(_previous:ReconciliationAllocationActionState,formData:FormData):Promise<ReconciliationAllocationActionState>{
 const p=z.object({organizationId:z.string().uuid(),lineId:z.string().uuid(),description:z.string().trim().min(3).max(240),notes:z.string().trim().max(2000).optional()}).safeParse(Object.fromEntries(formData));
 if(!p.success)return {error:"Vérifiez le libellé et les notes des frais bancaires."};
 let supabase;try{supabase=await context(p.data.organizationId);}catch{return {error:"Service indisponible."};}
 if(!supabase)return {error:"Accès responsable requis."};
 const {error}=await supabase.rpc("record_bank_fee_from_reconciliation_line",{target_organization_id:p.data.organizationId,target_line_id:p.data.lineId,target_description:p.data.description,target_notes:p.data.notes||null});
 if(error)return {error:error.code==="55000"?"Cette session est clôturée.":error.code==="23514"?"Cette ligne n’est pas éligible aux frais bancaires ou ne possède plus de reliquat.":"Comptabilisation refusée : vérifiez le solde disponible du compte, la date et le montant."};
 revalidatePath("/app/"+p.data.organizationId+"/cash/reconciliation");
 revalidatePath("/app/"+p.data.organizationId+"/expenses");
 revalidatePath("/app/"+p.data.organizationId+"/cash");
 return {success:"Frais bancaires comptabilisés, payés et rapprochés dans une seule opération."};
}
