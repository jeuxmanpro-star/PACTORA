import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";
async function access(organizationId:string){
 if(!/^[0-9a-f-]{36}$/i.test(organizationId))return {response:NextResponse.json({error:"Organisation invalide."},{status:400})};
 const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return {response:NextResponse.json({error:"Authentification requise."},{status:401})};
 const {data:membership}=await supabase.from("organization_memberships").select("status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active")return {response:NextResponse.json({error:"Accès à cette organisation refusé."},{status:403})};
 return {supabase};
}
export async function GET(_request:Request,{params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;const result=await access(organizationId);if("response"in result)return result.response;
 const {data,error}=await result.supabase.rpc("list_marketplace_creator_payout_requests",{p_limit:100});
 if(error)return NextResponse.json({error:error.code==="42501"?"Accès réservé aux administrateurs de la plateforme.":"Lecture de la file impossible."},{status:error.code==="42501"?403:500});
 return NextResponse.json({requests:data??[]},{headers:{"Cache-Control":"private, no-store"}});
}
export async function PATCH(request:Request,{params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;const result=await access(organizationId);if("response"in result)return result.response;
 let body:{requestId?:string;action?:string;note?:string;providerCode?:string;providerTransferRef?:string};
 try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const actions=["approve","processing","reject","paid"];
 if(!body.requestId||!/^[0-9a-f-]{36}$/i.test(body.requestId)||!body.action||!actions.includes(body.action)||String(body.note??"").length>1000)return NextResponse.json({error:"Décision invalide."},{status:400});
 if(body.action==="paid"&&(!body.providerTransferRef||body.providerTransferRef.trim().length>255||!body.providerCode))return NextResponse.json({error:"Référence de transfert confirmée obligatoire."},{status:400});
 const {error}=await result.supabase.rpc("review_marketplace_creator_payout_request",{
  p_request_id:body.requestId,p_action:body.action,p_note:String(body.note??""),
  p_provider_code:body.providerCode??null,p_provider_transfer_ref:body.providerTransferRef??null,
 });
 if(error)return NextResponse.json({error:error.code==="42501"?"Accès réservé aux administrateurs de la plateforme.":"Transition refusée. Vérifiez le statut de la demande et la référence de transfert."},{status:error.code==="42501"?403:409});
 return NextResponse.json({success:true,message:"Décision de reversement enregistrée."},{headers:{"Cache-Control":"no-store"}});
}
