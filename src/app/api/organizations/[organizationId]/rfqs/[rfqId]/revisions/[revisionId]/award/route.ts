import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
export async function POST(request:Request,context:{params:Promise<{organizationId:string;rfqId:string;revisionId:string}>}){
 const p=await context.params;let body:unknown;try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 if(typeof body!=="object"||body===null||!("issueDate" in body)||typeof body.issueDate!=="string")return NextResponse.json({error:"Date de commande invalide."},{status:400});
 let s;try{s=await createSupabaseServerClient();}catch{return NextResponse.json({error:"Service indisponible."},{status:503});}
 const {data:auth}=await s.auth.getUser();if(!auth.user)return NextResponse.json({error:"Session expirée."},{status:401});
 const {data,error}=await s.rpc("award_supplier_rfq_quote_revision",{target_organization_id:p.organizationId,target_rfq_id:p.rfqId,target_revision_id:p.revisionId,target_issue_date:body.issueDate,target_expected_date:"expectedDate" in body&&typeof body.expectedDate==="string"?body.expectedDate:null,target_notes:"notes" in body&&typeof body.notes==="string"?body.notes:null});
 if(error)return NextResponse.json({error:"Impossible de retenir cette révision."},{status:400});
 return NextResponse.json({purchaseOrderId:data});
}