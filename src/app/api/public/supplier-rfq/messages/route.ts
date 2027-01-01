import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { hashSupplierRfqToken,isSupplierRfqToken } from "@/lib/supplier-rfq-token";
export const runtime="nodejs";
export async function POST(request:Request){
 const parsed = await readBoundedJsonObject(request, 16384);
   if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
   if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
   const body: unknown = parsed.value;
 if(typeof body!=="object"||body===null||!("token" in body)||typeof body.token!=="string"||!isSupplierRfqToken(body.token))return NextResponse.json({error:"Invitation invalide."},{status:404});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)return NextResponse.json({error:"Service indisponible."},{status:503});
 const s=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}),hash=hashSupplierRfqToken(body.token);
 if("message" in body&&typeof body.message==="string"&&body.message.trim()){
  const {error}=await s.rpc("send_supplier_rfq_message_by_invitation",{target_token_hash:hash,target_body:body.message});
  if(error)return NextResponse.json({error:"Le message n'a pas pu être envoyé."},{status:400});
 }
 const [{data:messages,error:messageError},{data:attachments,error:attachmentError}]=await Promise.all([
  s.rpc("list_supplier_rfq_messages_by_invitation",{target_token_hash:hash}),
  s.rpc("list_supplier_rfq_attachments_by_invitation",{target_token_hash:hash})
 ]);
 if(messageError||attachmentError)return NextResponse.json({error:"Conversation indisponible."},{status:400});
 return NextResponse.json({messages:messages??[],attachments:attachments??[]},{headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}