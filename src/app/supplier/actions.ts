"use server";
import {createHash} from "node:crypto";
import {z} from "zod";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";

type ResponseState={error?:string;success?:string};
const tokenSchema=z.string().regex(/^[0-9a-f]{64}$/);
export async function submitSupplierResponseAction(_previous:ResponseState,formData:FormData):Promise<ResponseState>{
 const parsed=z.object({
  token:z.string(),decision:z.enum(["accepted","declined","change_requested"]),
  message:z.string().trim().max(3000).nullable(),
  proposedDate:z.union([z.iso.date(),z.literal("")]).nullable(),
 }).superRefine((value,ctx)=>{if(value.decision==="change_requested"&&!value.proposedDate)ctx.addIssue({code:"custom",path:["proposedDate"],message:"Date de livraison requise."});if(value.decision!=="change_requested"&&value.proposedDate)ctx.addIssue({code:"custom",path:["proposedDate"],message:"La date proposée est réservée aux demandes de modification."});}).safeParse({token:formData.get("token"),decision:formData.get("decision"),message:formData.get("message")||null,proposedDate:formData.get("proposedDate")||null});
 if(!parsed.success||!tokenSchema.safeParse(parsed.data?.token).success)return{error:"Le formulaire de réponse est invalide."};
 
 const hash=createHash("sha256").update(parsed.data.token,"utf8").digest("hex");
 try{
  const admin=createSupabaseAdminClient();
  const {error}=await admin.rpc("respond_to_purchase_order_supplier_portal",{
   target_token_hash:hash,target_decision:parsed.data.decision,target_message:parsed.data.message,
   target_proposed_delivery_date:parsed.data.proposedDate,
  });
  if(error)return{error:error.code==="42501"?"Ce lien fournisseur est expiré, révoqué ou invalide.":error.code==="23514"?"Cette commande n’accepte plus de réponse.":"La réponse n’a pas pu être enregistrée."};
  return{success:"Votre réponse a été transmise à l’organisation. Vous pouvez fermer cette page."};
 }catch{return{error:"Service temporairement indisponible. Réessayez plus tard."};}
}
