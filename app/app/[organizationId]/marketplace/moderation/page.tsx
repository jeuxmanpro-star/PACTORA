import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { MarketplaceModeration } from "./marketplace-moderation";

export const dynamic = "force-dynamic";

export default async function MarketplaceModerationPage({ params }: { params: Promise<{ organizationId: string }> }) {
 const { organizationId } = await params;
 let supabase;
 try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
 const { data: auth } = await supabase.auth.getUser();
 if (!auth.user) redirect("/auth/sign-in");
 const [{ data: organization }, { data: membership }, { data: moderator }] = await Promise.all([
  supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
  supabase.from("organization_memberships").select("status,role").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle(),
  supabase.rpc("is_marketplace_moderator"),
 ]);
 if (!organization || membership?.status !== "active") notFound();
 if (!moderator) notFound();
 const canManage = ["owner","admin","manager"].includes(membership.role);
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="marketplace" canManageFinance={canManage}>
  <main className="workspace-content">
   <section className="workspace-intro"><p className="eyebrow">PACTORA / MARKETPLACE</p><h1>Modération communautaire</h1><p>Protéger les créateurs et les utilisateurs grâce à des décisions cohérentes, réversibles et auditées.</p></section>
   <MarketplaceModeration organizationId={organizationId}/>
  </main>
 </WorkspaceShell>;
}
