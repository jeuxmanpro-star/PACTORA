import { NextResponse } from "next/server";
import { toMinorUnits } from "@/lib/marketplace/commerce";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(organizationId))return NextResponse.json({error:"Organisation invalide."},{status:400});
 const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {data:membership}=await supabase.from("organization_memberships").select("status,role").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))return NextResponse.json({error:"Demande réservée aux responsables de l’organisation créatrice."},{status:403});
 const {data:creatorPackage}=await supabase.from("marketplace_pact_packages").select("id").eq("publisher_organization_id",organizationId).eq("publisher_user_id",user.id).limit(1).maybeSingle();
 if(!creatorPackage)return NextResponse.json({error:"Aucune ressource publiée par ce compte dans cette organisation."},{status:403});
 let body:{amount?:number;currency?:string};try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const currency=String(body.currency??"XOF").toUpperCase();
 if(!["XOF","XAF","EUR","USD"].includes(currency))return NextResponse.json({error:"Devise non prise en charge."},{status:400});
 let amountMinor:number;try{amountMinor=toMinorUnits(Number(body.amount),currency);}catch{return NextResponse.json({error:"Montant de reversement invalide."},{status:400});}
 const {data:requestRow,error}=await supabase.rpc("create_marketplace_creator_payout_request",{p_amount_minor:amountMinor,p_currency:currency}).single();
 if(error)return NextResponse.json({error:error.message.includes("Insufficient")?"Solde disponible insuffisant.":error.message.includes("profile")?"Créez d’abord votre profil créateur.":"Impossible d’enregistrer la demande de reversement."},{status:error.message.includes("Insufficient")?409:400});
 return NextResponse.json({success:true,request:requestRow,message:"Demande de reversement enregistrée. Elle sera examinée avant tout transfert."},{headers:{"Cache-Control":"no-store"}});
}
