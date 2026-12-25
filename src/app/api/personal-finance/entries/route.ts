import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET(request:Request){
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const currency=new URL(request.url).searchParams.get("currency");
 let query=supabase.from("personal_financial_entries").select("id,entry_type,amount_minor,currency_code,category,description,merchant,payment_method,occurred_on,created_at")
  .eq("user_id",auth.user.id).order("occurred_on",{ascending:false}).order("created_at",{ascending:false}).limit(1000);
 if(currency&&/^[A-Z]{3}$/.test(currency))query=query.eq("currency_code",currency);
 const {data,error}=await query;
 if(error)return NextResponse.json({error:"Impossible de charger votre journal personnel."},{status:500});
 return NextResponse.json({entries:data??[]},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(request:Request){
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return NextResponse.json({error:"Authentification requise."},{status:401});
 let raw:string;try{raw=await request.text();}catch{return NextResponse.json({error:"Corps illisible."},{status:400});}
 if(new TextEncoder().encode(raw).byteLength>12000)return NextResponse.json({error:"Saisie trop volumineuse."},{status:413});
 let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return NextResponse.json({error:"Corps JSON invalide."},{status:400});}
 const type=body.entry_type;const amount=typeof body.amount_minor==="string"?body.amount_minor:String(body.amount_minor??"");
 const currency=typeof body.currency_code==="string"?body.currency_code.toUpperCase():"";
 const category=typeof body.category==="string"?body.category.trim():"";
 const description=typeof body.description==="string"?body.description.trim():"";
 const merchant=typeof body.merchant==="string"?body.merchant.trim():"";
 const method=body.payment_method;
 const date=typeof body.occurred_on==="string"?body.occurred_on:"";
 if(!["income","expense"].includes(String(type))||!/^\d{1,16}$/.test(amount)||BigInt(amount)<=0n||BigInt(amount)>1000000000000000n)
  return NextResponse.json({error:"Type ou montant invalide."},{status:400});
 if(!/^[A-Z]{3}$/.test(currency)||category.length<1||category.length>80||description.length>500||merchant.length>160)
  return NextResponse.json({error:"Devise, catégorie ou description invalide."},{status:400});
 if(!["cash","mobile_money","bank_transfer","card","other"].includes(String(method)))
  return NextResponse.json({error:"Mode de paiement invalide."},{status:400});
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date+"T00:00:00Z")))
  return NextResponse.json({error:"Date invalide."},{status:400});
 const {data,error}=await supabase.from("personal_financial_entries").insert({
  user_id:auth.user.id,entry_type:type,amount_minor:amount,currency_code:currency,category,description,merchant:merchant||null,payment_method:method,occurred_on:date
 }).select("id,entry_type,amount_minor,currency_code,category,description,merchant,payment_method,occurred_on,created_at").single();
 if(error||!data)return NextResponse.json({error:"Enregistrement impossible. Vérifiez que le journal personnel est activé."},{status:500});
 return NextResponse.json({entry:data},{status:201,headers:{"Cache-Control":"private, no-store"}});
}
