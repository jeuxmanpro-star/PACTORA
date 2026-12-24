import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context={params:Promise<{organizationId:string;channelId:string}>};
async function access(organizationId:string,channelId:string){
 const supabase=await createSupabaseServerClient();const {data:auth}=await supabase.auth.getUser();
 if(!auth.user)return {response:NextResponse.json({error:"Authentification requise."},{status:401})};
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active")return {response:NextResponse.json({error:"Accès refusé."},{status:403})};
 const {data:channel}=await supabase.from("organization_chat_channels").select("id").eq("id",channelId).eq("organization_id",organizationId).maybeSingle();
 if(!channel)return {response:NextResponse.json({error:"Salon introuvable."},{status:404})};
 return {supabase,user:auth.user,role:membership.role};
}
export async function GET(_request:Request,{params}:Context){
 const {organizationId,channelId}=await params;const ctx=await access(organizationId,channelId);if("response" in ctx)return ctx.response;
 const {data,error}=await ctx.supabase.from("organization_chat_messages").select("id,channel_id,author_id,body,reply_to_id,edited_at,created_at")
  .eq("channel_id",channelId).order("created_at",{ascending:false}).limit(100);
 if(error)return NextResponse.json({error:"Impossible de charger les messages."},{status:500});
 return NextResponse.json({messages:(data??[]).reverse(),currentUserId:ctx.user.id},{headers:{"Cache-Control":"private, no-store"}});
}
export async function POST(request:Request,{params}:Context){
 const {organizationId,channelId}=await params;const ctx=await access(organizationId,channelId);if("response" in ctx)return ctx.response;
 let raw:string;try{raw=await request.text();}catch{return NextResponse.json({error:"Corps illisible."},{status:400});}
 if(new TextEncoder().encode(raw).byteLength>12000)return NextResponse.json({error:"Message trop volumineux."},{status:413});
 let body:Record<string,unknown>;try{body=JSON.parse(raw);}catch{return NextResponse.json({error:"Corps JSON invalide."},{status:400});}
 const message=typeof body.body==="string"?body.body.trim():"";
 if(!message||message.length>8000)return NextResponse.json({error:"Le message doit contenir entre 1 et 8 000 caractères."},{status:400});
 const replyTo=typeof body.reply_to_id==="string"&&/^[0-9a-f-]{36}$/i.test(body.reply_to_id)?body.reply_to_id:null;
 if(replyTo){const {data:parent}=await ctx.supabase.from("organization_chat_messages").select("id").eq("id",replyTo).eq("channel_id",channelId).maybeSingle();if(!parent)return NextResponse.json({error:"Message de réponse introuvable."},{status:400});}
 const {data,error}=await ctx.supabase.from("organization_chat_messages").insert({channel_id:channelId,author_id:ctx.user.id,body:message,reply_to_id:replyTo}).select("id,channel_id,author_id,body,reply_to_id,edited_at,created_at").single();
 if(error||!data)return NextResponse.json({error:"Envoi du message impossible."},{status:500});
 return NextResponse.json({message:data},{status:201,headers:{"Cache-Control":"private, no-store"}});
}
