"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";

async function activeReviewer(){
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();
 if(!auth.user)throw new Error("Session opérateur requise.");
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer)throw new Error("Accès opérateur non autorisé.");
 return{admin,userId:auth.user.id};
}
export async function processTrustReviewEscalationsAction(){
 const {admin}=await activeReviewer();
 const {error}=await admin.rpc("process_organization_verification_review_escalations",{target_now:new Date().toISOString()});
 if(error)throw new Error("Impossible d’actualiser les escalades SLA.");
 revalidatePath("/admin/verification/evidence");
}
export async function acknowledgeTrustReviewNotificationAction(formData:FormData){
 const parsed=z.object({notificationId:z.string().uuid()}).safeParse({notificationId:formData.get("notificationId")});
 if(!parsed.success)throw new Error("Notification invalide.");
 const {admin,userId}=await activeReviewer();
 const {error}=await admin.rpc("acknowledge_platform_reviewer_notification",{
  target_notification_id:parsed.data.notificationId,target_reviewer_user_id:userId});
 if(error)throw new Error("Impossible d’accuser réception de cette notification.");
 revalidatePath("/admin/verification/evidence");
}
