import {createClient} from "@supabase/supabase-js";
import {NextResponse} from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import {hashSupplierRfqToken,isSupplierRfqToken} from "@/lib/supplier-rfq-token";
import {z} from "zod";
export const runtime="nodejs";
const schema=z.object({token:z.string().regex(/^[A-Za-z0-9_-]{43}$/),reference:z.string().max(100).nullable(),deliveryDays:z.number().int().min(0).max(3650).nullable(),validUntil:z.iso.date().nullable(),notes:z.string().max(3000).nullable(),lines:z.array(z.object({rfq_line_id:z.string().uuid(),unit_price_minor:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),tax_rate:z.number().min(0).max(100)})).min(1).max(100)});
export async function POST(request:Request){
 const parsed = await readBoundedJsonObject(request, 65536);
   if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
   if (parsed.kind === "invalid") return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
   const raw: unknown = parsed.value;
 const p=schema.safeParse(raw);if(!p.success||!isSupplierRfqToken(p.data?.token??""))return NextResponse.json({error:"Révision invalide."},{status:400});
 const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)return NextResponse.json({error:"Service indisponible."},{status:503});
 const s=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await s.rpc("submit_supplier_rfq_quote_revision_by_invitation",{target_token_hash:hashSupplierRfqToken(p.data.token),target_quote_reference:p.data.reference,target_delivery_days:p.data.deliveryDays,target_valid_until:p.data.validUntil,target_notes:p.data.notes,target_lines:p.data.lines});
 if(error||!data)return NextResponse.json({error:"La nouvelle proposition n'a pas pu être transmise."},{status:400});
 return NextResponse.json({revisionId:data},{headers:{"Cache-Control":"no-store"}});
}