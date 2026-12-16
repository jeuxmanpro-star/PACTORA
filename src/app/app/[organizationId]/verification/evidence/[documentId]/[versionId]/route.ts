import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request,{params}:{params:Promise<{organizationId:string;documentId:string;versionId:string}>}) {
  const {organizationId,documentId,versionId}=await params;
  let supabase;
  try { supabase=await createSupabaseServerClient(); }
  catch { return NextResponse.json({error:"Authentication unavailable"},{status:503}); }
  const {data:auth}=await supabase.auth.getUser();
  if(!auth.user) return NextResponse.json({error:"Authentication required"},{status:401});
  const {data:membership}=await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active"||!["owner","admin"].includes(membership.role))
    return NextResponse.json({error:"Institutional administrator access required"},{status:403});
  const {data:version,error}=await supabase.from("organization_verification_document_versions")
    .select("storage_path,original_filename").eq("id",versionId).eq("document_id",documentId)
    .eq("organization_id",organizationId).maybeSingle();
  if(error||!version) return NextResponse.json({error:"Evidence version not found"},{status:404});
  const {data,error:signingError}=await supabase.storage.from("pactora-institutional-evidence")
    .createSignedUrl(version.storage_path,60,{download:version.original_filename});
  if(signingError||!data?.signedUrl) return NextResponse.json({error:"Evidence download unavailable"},{status:403});
  return NextResponse.redirect(data.signedUrl,{headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
