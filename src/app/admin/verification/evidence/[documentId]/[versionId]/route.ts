import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
export const runtime="nodejs";export const dynamic="force-dynamic";
export async function GET(_request:Request,{params}:{params:Promise<{documentId:string;versionId:string}>}){
 const {documentId,versionId}=await params;let session,admin;
 try{session=await createSupabaseServerClient();admin=createSupabaseAdminClient();}catch{return NextResponse.json({error:"Reviewer service unavailable"},{status:503});}
 const {data:auth}=await session.auth.getUser();if(!auth.user)return NextResponse.json({error:"Authentication required"},{status:401});
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer)return NextResponse.json({error:"Platform reviewer access required"},{status:403});
 const {data:version,error}=await admin.from("organization_verification_document_versions").select("storage_path,original_filename")
  .eq("document_id",documentId).eq("id",versionId).maybeSingle();
 if(error||!version)return NextResponse.json({error:"Evidence version not found"},{status:404});
 const {data:signed,error:signError}=await admin.storage.from("pactora-institutional-evidence").createSignedUrl(version.storage_path,60,{download:version.original_filename});
 if(signError||!signed?.signedUrl)return NextResponse.json({error:"Evidence download unavailable"},{status:403});
 return NextResponse.redirect(signed.signedUrl,{headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"}});
}
