"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
const inputSchema=z.object({documentId:z.string().uuid()});
async function reviewerContext(){
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();
 if(!auth.user)throw new Error("Session opérateur requise.");
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id,active")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer)throw new Error("Accès opérateur non autorisé.");
 return{admin,userId:auth.user.id};
}
export async function claimInstitutionalEvidenceAction(formData:FormData){
 const parsed=inputSchema.safeParse({documentId:formData.get("documentId")});
 if(!parsed.success)throw new Error("Référence de pièce invalide.");
 const {admin,userId}=await reviewerContext();
 const {error}=await admin.rpc("claim_organization_verification_document",{
  target_document_id:parsed.data.documentId,target_reviewer_user_id:userId});
 if(error)throw new Error(error.message.includes("already assigned")?"Ce dossier est déjà attribué à un autre reviewer.":error.message.includes("Only actionable")?"Ce dossier n’est plus disponible à l’attribution.":"Impossible de prendre ce dossier en charge.");
 revalidatePath("/admin/verification/evidence");
}
export async function releaseInstitutionalEvidenceAction(formData:FormData){
 const parsed=inputSchema.safeParse({documentId:formData.get("documentId")});
 if(!parsed.success)throw new Error("Référence de pièce invalide.");
 const {admin,userId}=await reviewerContext();
 const {error}=await admin.rpc("release_organization_verification_document",{
  target_document_id:parsed.data.documentId,target_reviewer_user_id:userId});
 if(error)throw new Error(error.message.includes("Only the assigned")?"Seul le reviewer attribué peut libérer ce dossier.":"Impossible de libérer ce dossier.");
 revalidatePath("/admin/verification/evidence");
}
