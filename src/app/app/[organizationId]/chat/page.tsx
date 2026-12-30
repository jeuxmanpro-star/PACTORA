import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ChatWorkspace } from "./chat-workspace";
import "./chat.css";
export const dynamic = "force-dynamic";
export default async function ChatPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params; let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser(); if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: channels, error }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("organization_chat_channels").select("id,name,slug,description,created_at").eq("organization_id", organizationId).order("created_at", { ascending: true }).limit(100),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  const { data: members } = await supabase.from("organization_memberships").select("user_id").eq("organization_id", organizationId).eq("status", "active");
  const memberIds = (members ?? []).map((member) => member.user_id);
  const { data: profiles } = memberIds.length ? await supabase.from("profiles").select("user_id,display_name").in("user_id", memberIds) : { data: [] as { user_id: string; display_name: string | null }[] };
  const memberNames = Object.fromEntries((profiles ?? []).filter((profile) => profile.display_name).map((profile) => [profile.user_id, profile.display_name as string]));
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="chat" canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance={["owner", "admin", "manager"].includes(membership.role)}>
    <main className="workspace-content chat-page">
      <section className="workspace-intro"><p className="eyebrow">PACTORA · COLLABORATION</p><h1>Chat d’équipe.</h1><p>Un espace de discussion partagé pour coordonner les opérations, les projets et les décisions de votre organisation.</p></section>
      {error ? <section className="workspace-section"><p className="auth-error">Le chat d’équipe n’est pas encore initialisé. Appliquez la migration PACTORA Chat.</p></section>
        : <ChatWorkspace organizationId={organizationId} currentUserId={auth.user.id} initialChannels={channels ?? []} memberNames={memberNames} canCreate={["owner", "admin", "manager"].includes(membership.role)} canModerate={["owner", "admin"].includes(membership.role)} />}
    </main>
  </WorkspaceShell>;
}
