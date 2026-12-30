import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabase/server";
export const runtime="nodejs";
export async function GET(_request:Request,context:{params:Promise<{organizationId:string;attachmentId:string}>}){
 const p=await context.params;let s;try{s=await createSupabaseServerClient();}catch{return NextResponse.json({error:"Service indisponible."},{status:503});}
 const {data:auth}=await s.auth.getUser();if(!auth.user)return NextResponse.json({error:"Session expirée."},{status:401});
 const {data:attachment,error}=await s.from("supplier_rfq_attachments").select("object_path,original_name").eq("id",p.attachmentId).eq("organization_id",p.organizationId).maybeSingle();
 if(error||!attachment)return NextResponse.json({error:"Fichier introuvable."},{status:404});
 const {data:link,error:linkError}=await s.storage.from("pactora-private-documents").createSignedUrl(attachment.object_path,120,{download:attachment.original_name});
 if(linkError||!link)return NextResponse.json({error:"Téléchargement indisponible."},{status:403});
 return NextResponse.redirect(link.signedUrl,{headers:{"Cache-Control":"private, no-store"}});
}