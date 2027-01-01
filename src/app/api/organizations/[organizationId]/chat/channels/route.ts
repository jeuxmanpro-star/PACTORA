import { NextResponse } from "next/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context={params:Promise<{organizationId:string}>};
async function access(organizationId:string){
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return {response:NextResponse.json({error:"Authentification requise."},{status:401})};
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active")return {response:NextResponse.json({error:"Accès refusé."},{status:403})};
 return {supabase,user:auth.user,role:membership.role};
}
export async function GET(_request:Request,{params}:Context){
 const {organizationId}=await params;const ctx=await access(organizationId);if("response" in ctx)return ctx.response;
 const {data:channels,error}=await ctx.supabase.from("organization_chat_channels").select("id,name,slug,description,created_at").eq("organization_id",organizationId).order("created_at",{ascending:true}).limit(100);
 if(error)return NextResponse.json({error:"Impossible de charger les salons. Vérifiez la migration Chat."},{status:500});
 return NextResponse.json({channels:channels??[]},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(request:Request,{params}:Context){
 const {organizationId}=await params;const ctx=await access(organizationId);if("response" in ctx)return ctx.response;
 if(!["owner","admin","manager"].includes(ctx.role))return NextResponse.json({error:"Votre rôle ne permet pas de créer un salon."},{status:403});
  const parsed = await readBoundedJsonObject(request, 8_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
 const body = parsed.value;
 const name=typeof body.name==="string"?body.name.trim():"";const description=typeof body.description==="string"?body.description.trim().slice(0,240):"";
 if(name.length<2||name.length>80)return NextResponse.json({error:"Le nom doit contenir entre 2 et 80 caractères."},{status:400});
 const base=name.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,70)||"salon";
 const slug=base+"-"+crypto.randomUUID().slice(0,6);
 const {data,error}=await ctx.supabase.from("organization_chat_channels").insert({organization_id:organizationId,name,slug,description,created_by:ctx.user.id}).select("id,name,slug,description,created_at").single();
 if(error||!data)return NextResponse.json({error:"Impossible de créer le salon."},{status:500});
 return NextResponse.json({channel:data},{status:201,headers:{"Cache-Control":"private, no-store"}});
}
