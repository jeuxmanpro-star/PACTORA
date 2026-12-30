"use server";
import {createHash} from "node:crypto";
import {z} from "zod";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
type State={error?:string;success?:string};
const tokenSchema=z.string().regex(/^[0-9a-f]{64}$/);
export async function submitSupplierClaimResponseAction(_previous:State,formData:FormData):Promise<State>{
 const parsed=z.object({
  token:z.string(),decision:z.enum(["accept_claim","contest_claim","propose_resolution"]),
  proposedResolution:z.enum(["replacement_goods","supplier_credit_note","refund","price_correction","written_explanation"]).nullable(),
  proposedAmountMinor:z.preprocess(v=>v===null||v===""?null:Number(v),z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable()),
  message:z.string().trim().max(3000).nullable(),
 }).superRefine((v,c)=>{
  if(v.decision==="propose_resolution"&&!v.proposedResolution)c.addIssue({code:"custom",path:["proposedResolution"],message:"Choisissez une proposition de résolution."});
  if(v.decision!=="propose_resolution"&&(v.proposedResolution||v.proposedAmountMinor!==null))c.addIssue({code:"custom",path:["proposedResolution"],message:"Une proposition n'est permise qu'avec la décision correspondante."});
 }).safeParse({
  token:formData.get("token"),decision:formData.get("decision"),
  proposedResolution:formData.get("proposedResolution")||null,
  proposedAmountMinor:formData.get("proposedAmountMinor"),
  message:formData.get("message")||null,
 });
 if(!parsed.success||!tokenSchema.safeParse(parsed.data?.token).success)return{error:"La réponse est invalide ou incomplète."};
 try{
  const hash=createHash("sha256").update(parsed.data.token,"utf8").digest("hex");
  const admin=createSupabaseAdminClient();
  const {error}=await admin.rpc("respond_to_purchase_order_supplier_claim",{
   target_token_hash:hash,target_decision:parsed.data.decision,
   target_proposed_resolution:parsed.data.proposedResolution,
   target_proposed_amount_minor:parsed.data.proposedAmountMinor,target_message:parsed.data.message,
  });
  if(error)return{error:error.code==="42501"?"Ce lien fournisseur est expiré, révoqué ou invalide.":error.code==="23514"?"Une réponse a déjà été transmise ou le dossier n'accepte plus de réponse.":"La réponse n'a pas pu être enregistrée."};
  return{success:"Votre réponse a été transmise à l'organisation. Vous pouvez fermer cette page."};
 }catch{return{error:"Service temporairement indisponible. Réessayez plus tard."};}
}
