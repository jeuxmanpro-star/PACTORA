import {createClient} from "@supabase/supabase-js";
import {NextResponse} from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import {hashSupplierRfqToken,isSupplierRfqToken} from "@/lib/supplier-rfq-token";
import {z} from "zod";
export const runtime="nodejs";
const schema=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),name:z.string().min(1).max(180),mimeType:z.enum(["application/pdf","image/jpeg","image/png","image/webp","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]),size:z.number().int().positive().max(20971520)});
export async function POST(request:Request){
 const parsed = await readBoundedJsonObject(request, 8192);
   if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
   if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
   const raw: unknown = parsed.value;
 const p=schema.safeParse(raw);if(!p.success||!isSupplierRfqToken(p.data?.token??""))return NextResponse.json({error:"Fichier invalide (20 Mio maximum). "},{status:400});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)return NextResponse.json({error:"Service indisponible."},{status:503});
 const s=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await s.rpc("create_supplier_rfq_attachment_ticket",{target_token_hash:hashSupplierRfqToken(p.data.token),target_name:p.data.name,target_mime:p.data.mimeType,target_size:p.data.size});
 if(error||!data)return NextResponse.json({error:"Autorisation de dépôt refusée."},{status:403});
 return NextResponse.json(data,{headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}