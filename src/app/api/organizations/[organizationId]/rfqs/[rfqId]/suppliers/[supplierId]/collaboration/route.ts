import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{organizationId:string;rfqId:string;supplierId:string}>}){
 const p=await context.params;let s;try{s=await createSupabaseServerClient();}catch{return NextResponse.json({error:"Service indisponible."},{status:503});}
 const {data:auth}=await s.auth.getUser();if(!auth.user)return NextResponse.json({error:"Session expirée."},{status:401});
 const {data:membership}=await s.from("organization_memberships").select("role,status").eq("organization_id",p.organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))return NextResponse.json({error:"Accès refusé."},{status:403});
 const [{data:messages,error:mError},{data:attachments,error:aError},{data:revisions,error:rError}]=await Promise.all([
 s.rpc("list_supplier_rfq_messages",{target_organization_id:p.organizationId,target_rfq_id:p.rfqId,target_supplier_contact_id:p.supplierId}),
 s.from("supplier_rfq_attachments").select("id,original_name,mime_type,byte_size,uploaded_at").eq("organization_id",p.organizationId).eq("rfq_id",p.rfqId).eq("supplier_contact_id",p.supplierId).order("uploaded_at"),
 s.from("supplier_rfq_quote_revisions").select("id,revision_number,quote_reference,delivery_days,valid_until,notes,subtotal_minor,tax_minor,total_minor,status,submitted_at").eq("organization_id",p.organizationId).eq("rfq_id",p.rfqId).eq("supplier_contact_id",p.supplierId).order("revision_number",{ascending:false})
 ]);
 if(mError||aError||rError)return NextResponse.json({error:"Données de collaboration indisponibles."},{status:400});
 return NextResponse.json({messages:messages??[],attachments:attachments??[],revisions:revisions??[]},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(request:Request,context:{params:Promise<{organizationId:string;rfqId:string;supplierId:string}>}){
 const p=await context.params;let body:unknown;try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 if(typeof body!=="object"||body===null||!("message" in body)||typeof body.message!=="string"||body.message.trim().length<1||body.message.length>5000)return NextResponse.json({error:"Message invalide."},{status:400});
 let s;try{s=await createSupabaseServerClient();}catch{return NextResponse.json({error:"Service indisponible."},{status:503});}
 const {data:auth}=await s.auth.getUser();if(!auth.user)return NextResponse.json({error:"Session expirée."},{status:401});
 const {data,error}=await s.rpc("send_supplier_rfq_message",{target_organization_id:p.organizationId,target_rfq_id:p.rfqId,target_supplier_contact_id:p.supplierId,target_body:body.message});
 if(error)return NextResponse.json({error:"Le message n'a pas pu être envoyé."},{status:403});
 return NextResponse.json({messageId:data});
}