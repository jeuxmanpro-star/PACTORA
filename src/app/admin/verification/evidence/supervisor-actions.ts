"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
const schema=z.object({documentId:z.string().uuid(),targetReviewerId:z.string().uuid(),reason:z.string().trim().min(12).max(800)});
export async function reassignInstitutionalEvidenceAction(formData:FormData){
 const parsed=schema.safeParse({documentId:formData.get("documentId"),targetReviewerId:formData.get("targetReviewerId"),reason:formData.get("reason")});
 if(!parsed.success)throw new Error("Référence, reviewer ou justification invalide.");
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();if(!auth.user)throw new Error("Session superviseur requise.");
 const {data:grant}=await admin.from("platform_verification_supervisors").select("user_id,active")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)throw new Error("Habilitation superviseur non accordée.");
 const {error}=await admin.rpc("reassign_organization_verification_document",{
  target_document_id:parsed.data.documentId,target_supervisor_user_id:auth.user.id,
  target_reviewer_user_id:parsed.data.targetReviewerId,target_reason:parsed.data.reason});
 if(error)throw new Error(error.message.includes("Target reviewer")?"Le reviewer cible n’est plus actif.":error.message.includes("active assignment")?"Ce dossier ne possède plus d’affectation active.":"Réattribution refusée : vérifiez le dossier et la justification.");
 revalidatePath("/admin/verification/evidence");
}
