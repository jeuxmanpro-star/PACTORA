import {randomUUID} from "node:crypto";
import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {isInstitutionalEvidenceAccessAllowed} from "@/lib/institutional-verification/evidence-access";
export const runtime="nodejs";export const dynamic="force-dynamic";
async function recordSecurityEvent(admin:ReturnType<typeof createSupabaseAdminClient>,eventCode:string,actorId:string|null,organizationId:string|null,documentId:string|null,failureCode?:string){
 try{await admin.rpc("record_platform_security_event",{target_event_id:randomUUID(),target_event_code:eventCode,target_actor_user_id:actorId,target_organization_id:organizationId,target_document_id:documentId,target_metadata:failureCode?{failure_code:failureCode}:{}});}catch{/* Telemetry must never weaken the access decision. */}
}
export async function GET(_request:Request,{params}:{params:Promise<{documentId:string;versionId:string}>}){
 const {documentId,versionId}=await params;let session,admin;
 try{session=await createSupabaseServerClient();admin=createSupabaseAdminClient();}catch{return NextResponse.json({error:"Reviewer service unavailable"},{status:503});}
 const {data:auth}=await session.auth.getUser();
 if(!auth.user){await recordSecurityEvent(admin,"trust.evidence.access_denied",null,null,null,"unauthenticated");return NextResponse.json({error:"Authentication required"},{status:401});}
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer){await recordSecurityEvent(admin,"trust.evidence.access_denied",auth.user.id,null,null,"reviewer_not_active");return NextResponse.json({error:"Platform reviewer access required"},{status:403});}
 const {data:assignment,error:assignmentError}=await admin.from("organization_verification_review_assignments")
  .select("id,document_id,reviewer_user_id,status")
  .eq("document_id",documentId).eq("reviewer_user_id",auth.user.id).eq("status","active").maybeSingle();
 if(assignmentError){
  await recordSecurityEvent(admin,"trust.evidence.access_denied",auth.user.id,null,null,"assignment_lookup_failed");
  return NextResponse.json({error:"Evidence access unavailable"},{status:503});
 }
 const authorized=isInstitutionalEvidenceAccessAllowed({
  authenticatedUserId:auth.user.id,reviewerActive:true,requestedDocumentId:documentId,
  assignment:assignment?{documentId:assignment.document_id,reviewerUserId:assignment.reviewer_user_id,status:assignment.status}:null,
 });
 if(!authorized){
  // Do not echo or persist untrusted document identifiers: an unassigned resource is indistinguishable from a missing one.
  await recordSecurityEvent(admin,"trust.evidence.access_denied",auth.user.id,null,null,"assignment_required");
  return NextResponse.json({error:"Evidence version not found"},{status:404});
 }
 const {data:version,error}=await admin.from("organization_verification_document_versions").select("storage_path,original_filename,organization_id")
  .eq("document_id",documentId).eq("id",versionId).maybeSingle();
 if(error||!version){
  await recordSecurityEvent(admin,"trust.evidence.access_denied",auth.user.id,null,documentId,"evidence_version_not_found");
  return NextResponse.json({error:"Evidence version not found"},{status:404});
 }
 const {data:signed,error:signError}=await admin.storage.from("pactora-institutional-evidence").createSignedUrl(version.storage_path,60,{download:version.original_filename});
 if(signError||!signed?.signedUrl){await recordSecurityEvent(admin,"trust.evidence.access_denied",auth.user.id,version.organization_id,documentId,"signed_url_unavailable");return NextResponse.json({error:"Evidence download unavailable"},{status:403});}
 await recordSecurityEvent(admin,"trust.evidence.access_granted",auth.user.id,version.organization_id,documentId);
 return NextResponse.redirect(signed.signedUrl,{headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
