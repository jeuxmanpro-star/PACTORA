import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ChatWorkspace } from "./chat-workspace";
import "./chat.css";

export const dynamic = "force-dynamic";
export default async function ChatPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;let supabase;
 try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 const [{data:organization},{data:membership},{data:channels,error}]=await Promise.all([
  supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
  supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle(),
  supabase.from("organization_chat_channels").select("id,name,slug,description,created_at").eq("organization_id",organizationId).order("created_at",{ascending:true}).limit(100)
 ]);
 if(!organization||membership?.status!=="active")notFound();
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="chat" canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={["owner","admin","manager"].includes(membership.role)}>
  <main className="workspace-content chat-page">
   <section className="workspace-intro"><p className="eyebrow">PACTORA · COLLABORATION</p><h1>Chat d’équipe.</h1><p>Un espace de discussion partagé pour coordonner les opérations, les projets et les décisions de votre organisation.</p></section>
   {error?<section className="workspace-section"><p className="auth-error">Le chat d’équipe n’est pas encore initialisé. Appliquez la migration PACTORA Chat.</p></section>:<ChatWorkspace organizationId={organizationId} currentUserId={auth.user.id} initialChannels={channels??[]} canCreate={["owner","admin","manager"].includes(membership.role)}/>}
  </main>
 </WorkspaceShell>;
}
