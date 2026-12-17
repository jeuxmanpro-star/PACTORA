"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";

const createSchema=z.object({eventId:z.string().uuid(),title:z.string().trim().min(8).max(120),summary:z.string().trim().min(20).max(2000)});
const updateSchema=z.object({incidentId:z.string().uuid(),action:z.enum(["status","assign","note","link_evidence","recalculate_sla"]),value:z.string().max(2000).optional(),reason:z.string().trim().max(2000).optional()});
async function supervisorContext(){
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();if(!auth.user)throw new Error("Session superviseur requise.");
 const {data:grant}=await admin.from("platform_verification_supervisors").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)throw new Error("Habilitation superviseur non accordée.");
 return{admin,actorId:auth.user.id};
}
function refresh(id?:string){revalidatePath("/admin/verification/incidents");revalidatePath("/admin/verification/security");if(id)revalidatePath("/admin/verification/incidents?id="+id);}
export async function createSecurityIncidentAction(formData:FormData){
 const parsed=createSchema.safeParse({eventId:formData.get("eventId"),title:formData.get("title"),summary:formData.get("summary")});
 if(!parsed.success)throw new Error("Titre, résumé ou événement source invalide.");
 const {admin,actorId}=await supervisorContext();
 const {data,error}=await admin.rpc("create_platform_security_incident",{target_supervisor_user_id:actorId,target_security_event_id:parsed.data.eventId,target_title:parsed.data.title,target_summary:parsed.data.summary});
 if(error||!data)throw new Error("Création du dossier refusée. L’événement est peut-être déjà rattaché.");
 refresh(data);redirect("/admin/verification/incidents?id="+data+"&created=1");
}
export async function updateSecurityIncidentAction(formData:FormData){
 const parsed=updateSchema.safeParse({incidentId:formData.get("incidentId"),action:formData.get("action"),value:formData.get("value")??undefined,reason:formData.get("reason")??undefined});
 if(!parsed.success)throw new Error("Action ou paramètres de dossier invalides.");
 const {admin,actorId}=await supervisorContext();
 const {error}=await admin.rpc("update_platform_security_incident",{target_supervisor_user_id:actorId,target_incident_id:parsed.data.incidentId,target_action:parsed.data.action,target_value:parsed.data.value??null,target_reason:parsed.data.reason??null});
 if(error)throw new Error("Opération sur le dossier refusée. Vérifiez le statut, le responsable et le motif.");
 refresh(parsed.data.incidentId);redirect("/admin/verification/incidents?id="+parsed.data.incidentId+"&updated=1");
}
