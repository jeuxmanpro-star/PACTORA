"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type PortalState={error?:string;success?:string;token?:string;revokedCount?:number};
const schema=z.object({organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid(),validDays:z.coerce.number().int().min(1).max(30)});
async function authenticatedClient(){const db=await createSupabaseServerClient();const {data}=await db.auth.getUser();return data.user?db:null;}

export async function createSupplierPortalLinkAction(_previous:PortalState,formData:FormData):Promise<PortalState>{
 const parsed=schema.safeParse({organizationId:formData.get("organizationId"),purchaseOrderId:formData.get("purchaseOrderId"),validDays:formData.get("validDays")??14});
 if(!parsed.success)return{error:"Durée du lien invalide."};
 let db;try{db=await authenticatedClient();}catch{return{error:"Service indisponible."};}
 if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("create_purchase_order_supplier_portal_link",{target_organization_id:parsed.data.organizationId,target_purchase_order_id:parsed.data.purchaseOrderId,target_valid_days:parsed.data.validDays});
 if(error)return{error:error.code==="42501"?"Seul un responsable peut partager ce bon.":error.code==="23514"?"Seuls les bons émis peuvent être partagés.":"Le lien fournisseur n'a pas pu être créé."};
 revalidatePath("/app/"+parsed.data.organizationId+"/procurement");
 return{success:"Lien sécurisé créé. Les anciens liens ont été révoqués.",token:String(data)};
}

export async function revokeSupplierPortalLinksAction(_previous:PortalState,formData:FormData):Promise<PortalState>{
 const parsed=z.object({organizationId:z.string().uuid(),purchaseOrderId:z.string().uuid()}).safeParse({organizationId:formData.get("organizationId"),purchaseOrderId:formData.get("purchaseOrderId")});
 if(!parsed.success)return{error:"Référence de commande invalide."};
 let db;try{db=await authenticatedClient();}catch{return{error:"Service indisponible."};}
 if(!db)return{error:"Session expirée."};
 const {data,error}=await db.rpc("revoke_purchase_order_supplier_portal_links",{target_organization_id:parsed.data.organizationId,target_purchase_order_id:parsed.data.purchaseOrderId});
 if(error)return{error:error.code==="42501"?"Seul un responsable peut révoquer les accès.":"La révocation n'a pas abouti."};
 revalidatePath("/app/"+parsed.data.organizationId+"/procurement");
 return{success:Number(data)>0?"Tous les liens actifs ont été révoqués.":"Aucun lien actif à révoquer.",revokedCount:Number(data)};
}
