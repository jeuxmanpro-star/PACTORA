import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";
async function getAdmin(){const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();return {supabase,user,allowed:user?.app_metadata?.role==="platform_admin"};}
export async function GET(){
 const {supabase,user,allowed}=await getAdmin();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 if(!allowed)return NextResponse.json({error:"Accès réservé aux administrateurs de la plateforme."},{status:403});
 const {data,error}=await supabase.rpc("list_marketplace_creator_payout_requests",{p_limit:100});
 if(error)return NextResponse.json({error:"Impossible de charger les demandes de reversement."},{status:403});
 return NextResponse.json({requests:data??[]},{headers:{"Cache-Control":"private, no-store"}});
}
export async function PATCH(request:Request){
 const {supabase,user,allowed}=await getAdmin();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 if(!allowed)return NextResponse.json({error:"Accès réservé aux administrateurs de la plateforme."},{status:403});
 let body:{requestId?:string;action?:string;note?:string;providerCode?:string;providerTransferRef?:string};
 try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const requestId=String(body.requestId??""),action=String(body.action??""),note=String(body.note??"").trim();
 if(!/^[0-9a-f-]{36}$/i.test(requestId)||!["approve","processing","reject","paid"].includes(action)||note.length>1000)return NextResponse.json({error:"Décision invalide."},{status:400});
 const providerCode=body.providerCode?String(body.providerCode):null,providerTransferRef=body.providerTransferRef?String(body.providerTransferRef).trim():null;
 if(providerCode&&!["cinetpay","paydunya","manual"].includes(providerCode))return NextResponse.json({error:"Prestataire invalide."},{status:400});
 if(action==="paid"&&(!providerCode||!providerTransferRef||providerTransferRef.length>255))return NextResponse.json({error:"Un prestataire et une référence de transfert confirmée sont obligatoires."},{status:400});
 const {error}=await supabase.rpc("review_marketplace_creator_payout_request",{p_request_id:requestId,p_action:action,p_note:note||null,p_provider_code:providerCode,p_provider_transfer_ref:providerTransferRef});
 if(error)return NextResponse.json({error:"Transition impossible. Vérifiez le statut actuel de la demande."},{status:409});
 return NextResponse.json({success:true,message:"Décision de reversement enregistrée."},{headers:{"Cache-Control":"no-store"}});
}
