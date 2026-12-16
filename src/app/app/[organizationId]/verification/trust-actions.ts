"use server";
import {revalidatePath} from "next/cache";
import {z} from "zod";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export type TrustAssessmentState={error?:string;result?:Record<string,unknown>};
export async function refreshInstitutionalTrustAction(_previous:TrustAssessmentState,formData:FormData):Promise<TrustAssessmentState>{
 const organizationId=String(formData.get("organizationId")??"");
 if(!z.string().uuid().safeParse(organizationId).success)return {error:"Organisation invalide."};
 try{const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();if(!auth.user)return {error:"Reconnectez-vous pour actualiser l’évaluation."};
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(m?.status!=="active"||!["owner","admin"].includes(m.role))return {error:"Accès réservé aux responsables de l’organisation."};
 const {data,error}=await supabase.rpc("assess_organization_trust",{target_organization_id:organizationId});
 if(error)return {error:"Évaluation impossible. Vérifiez que la migration Trust Engine est disponible."};
 revalidatePath("/app/"+organizationId+"/verification");return {result:data as Record<string,unknown>};
 }catch{return {error:"Le service d’évaluation est indisponible."};}
}
