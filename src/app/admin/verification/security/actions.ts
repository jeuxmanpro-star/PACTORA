"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
const schema=z.object({eventId:z.string().uuid(),action:z.enum(["acknowledged","resolved","reopened"]),reason:z.string().trim().min(12).max(500)});
export async function updatePlatformSecurityEventAction(formData:FormData){
 const parsed=schema.safeParse({eventId:formData.get("eventId"),action:formData.get("action"),reason:formData.get("reason")});
 if(!parsed.success)throw new Error("Action ou motif invalide.");
 const session=await createSupabaseServerClient(),{data:auth}=await session.auth.getUser();if(!auth.user)throw new Error("Session superviseur requise.");
 const admin=createSupabaseAdminClient(),{data:grant}=await admin.from("platform_verification_supervisors").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)throw new Error("Habilitation superviseur non accordée.");
 const {error}=await admin.rpc("update_platform_security_event",{target_supervisor_user_id:auth.user.id,target_event_id:parsed.data.eventId,target_action:parsed.data.action,target_reason:parsed.data.reason});
 if(error)throw new Error("Mise à jour de l’incident refusée.");
 revalidatePath("/admin/verification/security");redirect("/admin/verification/security?updated=1");
}
