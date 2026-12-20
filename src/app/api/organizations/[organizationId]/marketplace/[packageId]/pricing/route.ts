import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";
export async function PATCH(request:Request,{params}:{params:Promise<{organizationId:string;packageId:string}>}){
 const {organizationId,packageId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(organizationId)||!/^[0-9a-f-]{36}$/i.test(packageId))return NextResponse.json({error:"Référence invalide."},{status:400});
 const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))return NextResponse.json({error:"Action réservée aux responsables de l’organisation."},{status:403});
 let body:{pricingModel?:string;amountMinor?:number;currency?:string};
 try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const pricingModel=body.pricingModel;
 const amount=body.amountMinor;
 const currency=typeof body.currency==="string"?body.currency.toUpperCase():"";
 if(pricingModel==="paid"&&(!Number.isSafeInteger(amount)||!amount||amount<1||!["XOF","XAF","EUR","USD"].includes(currency)))return NextResponse.json({error:"Montant ou devise non pris en charge."},{status:400});
 if(pricingModel!=="paid"&&pricingModel!=="free")return NextResponse.json({error:"Tarification invalide."},{status:400});
 const {data,error}=await supabase.rpc("set_marketplace_pact_pricing",{p_package_id:packageId,p_pricing_model:pricingModel,p_price_amount_minor:pricingModel==="paid"?amount:null,p_price_currency:pricingModel==="paid"?currency:null});
 if(error)return NextResponse.json({error:error.message.includes("permission")?"Vous devez être responsable de l’organisation qui a publié cette ressource.":"Modification du prix impossible."},{status:error.message.includes("permission")?403:409});
 return NextResponse.json({success:true,listing:data,message:pricingModel==="free"?"Ressource publiée gratuitement.":"Prix de la ressource mis à jour."},{headers:{"Cache-Control":"no-store"}});
}
