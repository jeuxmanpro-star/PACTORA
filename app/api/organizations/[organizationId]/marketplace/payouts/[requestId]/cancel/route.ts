import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";

export async function POST(_request:Request,{params}:{params:Promise<{organizationId:string;requestId:string}>}){
 const {organizationId,requestId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(organizationId)||!/^[0-9a-f-]{36}$/i.test(requestId)){
  return NextResponse.json({error:"Référence de demande invalide."},{status:400});
 }
 const supabase=await createSupabaseServerClient();
 const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});

 // Ownership and the cancellable state are enforced atomically by the database function.
 // Cancellation remains available even if the creator's organization membership changes.
 const {error}=await supabase.rpc("cancel_marketplace_creator_payout_request",{p_request_id:requestId});
 if(error){
  const forbidden=error.code==="42501";
  return NextResponse.json({error:forbidden?"Demande introuvable ou accès refusé.":error.message.includes("Only pending")?"Seules les demandes encore à examiner peuvent être annulées.":"Annulation impossible. Actualisez votre historique."},{status:forbidden?404:409});
 }
 return NextResponse.json({success:true,message:"Demande annulée. Le montant réservé est de nouveau disponible."},{headers:{"Cache-Control":"no-store"}});
}
