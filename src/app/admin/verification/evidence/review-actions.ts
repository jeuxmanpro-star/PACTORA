"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
export interface TrustReviewState{error?:string;success?:string;vaultId?:string;vaultSha256?:string;}
const schema=z.object({documentId:z.string().uuid(),versionId:z.string().uuid(),
 decision:z.enum(["under_review","accepted","rejected","replacement_requested","expired"]),
 reasonCode:z.string().trim().max(80).optional(),message:z.string().trim().max(1200).optional(),expiresAt:z.string().optional()});
export async function reviewInstitutionalEvidenceAction(_previous:TrustReviewState,formData:FormData):Promise<TrustReviewState>{
 const parsed=schema.safeParse({documentId:formData.get("documentId"),versionId:formData.get("versionId"),
  decision:formData.get("decision"),reasonCode:formData.get("reasonCode")||undefined,
  message:formData.get("message")||undefined,expiresAt:formData.get("expiresAt")||undefined});
 if(!parsed.success)return{error:"Décision ou référence de pièce invalide."};
 if(["rejected","replacement_requested"].includes(parsed.data.decision)&&(!parsed.data.message||parsed.data.message.length<8))
  return{error:"Une explication claire d’au moins 8 caractères est obligatoire."};
 if(parsed.data.expiresAt&&!/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.expiresAt))return{error:"Date d’expiration invalide."};
 let session,admin;
 try{session=await createSupabaseServerClient();admin=createSupabaseAdminClient();}catch{return{error:"Console de revue indisponible."};}
 const {data:auth}=await session.auth.getUser();
 if(!auth.user)return{error:"Session opérateur requise."};
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id,active")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer)return{error:"Accès opérateur non autorisé."};
 const {data:doc}=await admin.from("organization_verification_documents").select("id,organization_id,latest_version_id")
  .eq("id",parsed.data.documentId).maybeSingle();
 if(!doc||doc.latest_version_id!==parsed.data.versionId)return{error:"Cette version n’est plus la version courante."};
 const {data:assignment}=await admin.from("organization_verification_review_assignments").select("id,reviewer_user_id,status")
  .eq("document_id",doc.id).eq("status","active").maybeSingle();
 if(!assignment||assignment.reviewer_user_id!==auth.user.id)return{error:"Prenez d’abord ce dossier en charge. Seul le reviewer attribué peut décider."};
 const {data,error}=await admin.rpc("review_organization_verification_document",{
  target_document_id:parsed.data.documentId,target_version_id:parsed.data.versionId,target_decision:parsed.data.decision,
  target_reason_code:parsed.data.reasonCode??null,target_request_message:parsed.data.message??null,
  target_expires_at:parsed.data.expiresAt||null,target_reviewer_user_id:auth.user.id});
 if(error)return{error:error.message.includes("Start review")?"Commencez par placer cette pièce en cours d’examen.":error.message.includes("explanation")?"Une explication est obligatoire pour cette décision.":"La décision n’a pas été enregistrée : vérifiez le statut actuel du dossier."};
 const result=Array.isArray(data)?data[0]:data;
 revalidatePath("/admin/verification/evidence");
 revalidatePath("/app/"+doc.organization_id+"/verification");
 return{success:parsed.data.decision==="accepted"?"Pièce acceptée et Evidence Vault scellé.":"Décision de revue enregistrée.",
  vaultId:result?.vault_id??undefined,vaultSha256:result?.vault_sha256??undefined};
}
