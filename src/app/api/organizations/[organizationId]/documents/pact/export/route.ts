import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createEmptyPactManifest,exportPactPackage,PACT_FORMAT_MIME,PactFormatError} from "@/lib/pact-format";
export const runtime="nodejs";
export async function POST(request:Request,{params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;
 if(!/^[0-9a-f-]{36}$/i.test(organizationId))return NextResponse.json({error:"Organisation invalide."},{status:400});
 const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();
 if(!user)return NextResponse.json({error:"Authentification requise."},{status:401});
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(m?.status!=="active"||!["owner","admin","manager","member"].includes(m.role))return NextResponse.json({error:"Accès refusé."},{status:403});
 let body:{title?:string;kind?:string};try{body=await request.json();}catch{return NextResponse.json({error:"Requête invalide."},{status:400});}
 const title=String(body.title??"").trim();const kind=String(body.kind??"custom");
 if(!title||title.length>240||!["invoice","receipt","quote","purchase_order","delivery_note","deposit_slip","voucher","coupon","letter","certificate","report","template","custom"].includes(kind))return NextResponse.json({error:"Titre ou type de document invalide."},{status:400});
 try{const manifest=createEmptyPactManifest(title,kind);const bytes=exportPactPackage(manifest,new Map());return new NextResponse(bytes as BodyInit,{status:200,headers:{"Content-Type":PACT_FORMAT_MIME,"Content-Disposition":`attachment; filename="pactora-document.pact"`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});}catch(e){return NextResponse.json({error:e instanceof PactFormatError?e.message:"Export .PACT impossible."},{status:422});}
}
