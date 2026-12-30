import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function MarketplaceCreatorPage({ params }: { params: Promise<{ organizationId: string; slug: string }> }) {
  const { organizationId, slug } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }, { data: creator }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
    supabase.from("marketplace_creator_profiles").select("user_id,slug,display_name,bio,website_url,created_at").eq("slug", slug).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active" || !creator) notFound();
  const { data: packages } = await supabase.from("marketplace_pact_packages")
    .select("id,title,description,category,version,license,download_count,published_at")
    .eq("publisher_user_id", creator.user_id).eq("status", "published")
    .order("published_at", { ascending: false }).limit(100);
  const rows = packages ?? [];
  const installations = rows.reduce((sum, item) => sum + Number(item.download_count ?? 0), 0);
  const canManage = ["owner", "admin", "manager"].includes(membership.role);
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="marketplace" canManageFinance={canManage}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">MARKETPLACE / CRÉATEUR</p>
        <h1>{creator.display_name}</h1>
        <p>{creator.bio || "Créateur de ressources natives pour l’écosystème Pactora."}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="rounded-full border px-3 py-1 text-sm">{rows.length} ressource(s)</span>
          <span className="rounded-full border px-3 py-1 text-sm">{installations.toLocaleString("fr-FR")} installation(s)</span>
          {creator.website_url ? <a className="quiet-button" href={creator.website_url} target="_blank" rel="noopener noreferrer">Site du créateur ↗</a> : null}
          <Link className="quiet-button" href={"/app/" + organizationId + "/marketplace?type=pact"}>Retour au marketplace</Link>
        </div>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">CATALOGUE DU STUDIO</p><h2>Ressources publiées</h2></div><span>{rows.length} publication(s)</span></div>
        {rows.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rows.map(item => <article key={item.id} className="file-card flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold uppercase tracking-wide opacity-65">{item.category.replaceAll("_", " ")}</span><span className="text-xs opacity-60">v{item.version}</span></div>
          <h3 className="text-lg font-semibold">{item.title}</h3>
          <p className="text-sm opacity-75">{item.description}</p>
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs opacity-70"><span>{Number(item.download_count).toLocaleString("fr-FR")} installation(s)</span><span>{item.license}</span></div>
          <p className="text-xs opacity-60">Publié le {new Date(item.published_at).toLocaleDateString("fr-FR")}</p>
        </article>)}</div> : <p className="workspace-empty">Ce créateur n’a pas encore de ressource publiée.</p>}
      </section>
    </main>
  </WorkspaceShell>;
}
