import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(_request:Request,{params}:{params:Promise<{organizationId:string;vaultId:string}>}){
 const {organizationId,vaultId}=await params;let supabase;
 try{supabase=await createSupabaseServerClient();}catch{return NextResponse.json({error:"Authentication unavailable"},{status:503});}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)return NextResponse.json({error:"Authentication required"},{status:401});
 const {data:membership}=await supabase.from("organization_memberships").select("role,status")
  .eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin"].includes(membership.role))
  return NextResponse.json({error:"Institutional administrator access required"},{status:403});
 const {data:vault,error}=await supabase.from("organization_verification_evidence_vaults")
  .select("id,organization_id,document_id,document_version_id,snapshot_payload,snapshot_canonical_json,snapshot_sha256,reviewer_user_id,created_at")
  .eq("id",vaultId).eq("organization_id",organizationId).maybeSingle();
 if(error||!vault)return NextResponse.json({error:"Evidence vault not found"},{status:404});
 const actualDigest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(vault.snapshot_canonical_json));
 const actualHex=Array.from(new Uint8Array(actualDigest)).map(x=>x.toString(16).padStart(2,"0")).join("");
 if(actualHex!==vault.snapshot_sha256)return NextResponse.json({error:"Evidence vault integrity check failed"},{status:409});
 return new NextResponse(vault.snapshot_canonical_json,{status:200,headers:{
  "Content-Type":"application/json; charset=utf-8",
  "Content-Disposition":'attachment; filename="pactora-institutional-evidence-'+vault.id+'.json"',
  "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
  "X-Pactora-Snapshot-SHA256":vault.snapshot_sha256
 }});
}
