import {createClient} from "@supabase/supabase-js";
import {NextResponse} from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import {hashSupplierRfqToken,isSupplierRfqToken} from "@/lib/supplier-rfq-token";
import {z} from "zod";
export const runtime="nodejs";
const schema=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),objectPath:z.string().regex(/^supplier-rfq\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/i)});
export async function POST(request:Request){
 const parsed = await readBoundedJsonObject(request, 8192);
   if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
   if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
   const raw: unknown = parsed.value;
 const p=schema.safeParse(raw);if(!p.success||!isSupplierRfqToken(p.data?.token??""))return NextResponse.json({error:"Dépôt invalide."},{status:400});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)return NextResponse.json({error:"Service indisponible."},{status:503});
 const s=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await s.rpc("finalize_supplier_rfq_attachment",{target_token_hash:hashSupplierRfqToken(p.data.token),target_path:p.data.objectPath});
 if(error||!data)return NextResponse.json({error:"Le fichier n'a pas pu être enregistré."},{status:400});
 return NextResponse.json({attachment:data},{headers:{"Cache-Control":"no-store"}});
}