import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context={params:Promise<{entryId:string}>};
export async function DELETE(_request:Request,{params}:Context){
 const {entryId}=await params;if(!/^[0-9a-f-]{36}$/i.test(entryId))return NextResponse.json({error:"Opération introuvable."},{status:404});
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {error,count}=await supabase.from("personal_financial_entries").delete({count:"exact"}).eq("id",entryId).eq("user_id",auth.user.id);
 if(error||count===0)return NextResponse.json({error:"Suppression impossible."},{status:404});
 return NextResponse.json({success:true});
}

export async function PUT(request:Request,{params}:Context){
 const {entryId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(entryId))return NextResponse.json({error:"Opération introuvable."},{status:404});
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return NextResponse.json({error:"Authentification requise."},{status:401});
 let raw:string;try{raw=await request.text();}catch{return NextResponse.json({error:"Corps illisible."},{status:400});}
 if(new TextEncoder().encode(raw).byteLength>12000)return NextResponse.json({error:"Saisie trop volumineuse."},{status:413});
 let body:Record<string,unknown>;
 try{const parsed:unknown=JSON.parse(raw);if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))throw new Error();body=parsed as Record<string,unknown>;}
 catch{return NextResponse.json({error:"Corps JSON invalide."},{status:400});}
 const type=body.entry_type;
 const amount=typeof body.amount_minor==="string"?body.amount_minor:String(body.amount_minor??"");
 const currency=typeof body.currency_code==="string"?body.currency_code.toUpperCase():"";
 const category=typeof body.category==="string"?body.category.trim():"";
 const description=typeof body.description==="string"?body.description.trim():"";
 const merchant=typeof body.merchant==="string"?body.merchant.trim():"";
 const method=body.payment_method;
 const date=typeof body.occurred_on==="string"?body.occurred_on:"";
 const parsedDate=/^\\d{4}-\\d{2}-\\d{2}$/.test(date)?new Date(date+"T00:00:00.000Z"):null;
 const validDate=!!parsedDate&&!Number.isNaN(parsedDate.getTime())&&parsedDate.toISOString().slice(0,10)===date;
 if(!["income","expense"].includes(String(type))||!/^\\d{1,16}$/.test(amount)||BigInt(amount)<=0n||BigInt(amount)>1000000000000000n)
  return NextResponse.json({error:"Type ou montant invalide."},{status:400});
 if(!/^[A-Z]{3}$/.test(currency)||category.length<1||category.length>80||description.length>500||merchant.length>160)
  return NextResponse.json({error:"Devise, catégorie ou description invalide."},{status:400});
 if(!["cash","mobile_money","bank_transfer","card","other"].includes(String(method)))
  return NextResponse.json({error:"Mode de paiement invalide."},{status:400});
 if(!validDate)return NextResponse.json({error:"Date invalide."},{status:400});
 const {data,error}=await supabase.from("personal_financial_entries").update({
  entry_type:type,amount_minor:amount,currency_code:currency,category,description,merchant:merchant||null,payment_method:method,occurred_on:date
 }).eq("id",entryId).eq("user_id",auth.user.id)
  .select("id,entry_type,amount_minor,currency_code,category,description,merchant,payment_method,occurred_on,created_at").maybeSingle();
 if(error)return NextResponse.json({error:"Modification impossible."},{status:500});
 if(!data)return NextResponse.json({error:"Opération introuvable."},{status:404});
 return NextResponse.json({entry:data},{headers:{"Cache-Control":"private, no-store"}});
}
