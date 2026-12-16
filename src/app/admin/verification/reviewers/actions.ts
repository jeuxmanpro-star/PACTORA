"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
const reviewerSchema=z.object({userId:z.string().uuid(),displayName:z.string().trim().min(2).max(120)});
const idSchema=z.object({userId:z.string().uuid()});
async function supervisorContext(){
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();if(!auth.user)throw new Error("Session superviseur requise.");
 const {data:grant}=await admin.from("platform_verification_supervisors").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)throw new Error("Habilitation superviseur non accordée.");
 return{admin,actorId:auth.user.id};
}
function refresh(){revalidatePath("/admin/verification/reviewers");revalidatePath("/admin/verification/command-center");revalidatePath("/admin/verification/evidence");}
export async function activatePlatformReviewerAction(formData:FormData){
 const parsed=reviewerSchema.safeParse({userId:formData.get("userId"),displayName:formData.get("displayName")});
 if(!parsed.success)throw new Error("Identifiant ou nom affiché invalide.");
 const {admin,actorId}=await supervisorContext();
 const {data,error}=await admin.auth.admin.getUserById(parsed.data.userId);
 if(error||!data.user)throw new Error("Aucun compte Pactora ne correspond à cet identifiant.");
 const {error:rpcError}=await admin.rpc("manage_platform_verification_reviewer",{target_actor_user_id:actorId,target_user_id:parsed.data.userId,target_display_name:parsed.data.displayName,target_active:true});
 if(rpcError)throw new Error(rpcError.message.includes("Self-management")?"Vous ne pouvez pas modifier votre propre habilitation.":"Activation reviewer refusée. Vérifiez le compte et les habilitations.");
 refresh();redirect("/admin/verification/reviewers?result=reviewer-activated");
}
export async function deactivatePlatformReviewerAction(formData:FormData){
 const parsed=idSchema.safeParse({userId:formData.get("userId")});if(!parsed.success)throw new Error("Identifiant invalide.");
 const {admin,actorId}=await supervisorContext();
 const {error}=await admin.rpc("manage_platform_verification_reviewer",{target_actor_user_id:actorId,target_user_id:parsed.data.userId,target_display_name:"",target_active:false});
 if(error)throw new Error(error.message.includes("active dossiers")?"Réattribuez ou libérez les dossiers actifs avant la désactivation.":error.message.includes("supervisor access")?"Révoquez d’abord l’accès superviseur.":"Désactivation reviewer refusée.");
 refresh();redirect("/admin/verification/reviewers?result=reviewer-deactivated");
}
export async function grantPlatformSupervisorAction(formData:FormData){
 const parsed=idSchema.safeParse({userId:formData.get("userId")});if(!parsed.success)throw new Error("Identifiant invalide.");
 const {admin,actorId}=await supervisorContext();
 const {error}=await admin.rpc("manage_platform_verification_supervisor",{target_actor_user_id:actorId,target_user_id:parsed.data.userId,target_active:true});
 if(error)throw new Error(error.message.includes("active reviewer")?"Activez d’abord le compte reviewer.":"Promotion superviseur refusée.");
 refresh();redirect("/admin/verification/reviewers?result=supervisor-granted");
}
export async function revokePlatformSupervisorAction(formData:FormData){
 const parsed=idSchema.safeParse({userId:formData.get("userId")});if(!parsed.success)throw new Error("Identifiant invalide.");
 const {admin,actorId}=await supervisorContext();
 const {error}=await admin.rpc("manage_platform_verification_supervisor",{target_actor_user_id:actorId,target_user_id:parsed.data.userId,target_active:false});
 if(error)throw new Error(error.message.includes("At least one active supervisor")?"Impossible de révoquer le dernier superviseur actif.":"Révocation superviseur refusée.");
 refresh();redirect("/admin/verification/reviewers?result=supervisor-revoked");
}
