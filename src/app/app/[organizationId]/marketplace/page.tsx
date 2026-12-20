import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { documentTemplates, stampTemplatePresets } from "@/lib/document-template-catalog";
import type { DocumentTemplateCategory } from "@/lib/document-template-catalog";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CommunityMarketplace } from "./community-marketplace";
import { MarketplaceStudio } from "./marketplace-studio";

export const dynamic = "force-dynamic";

type MarketplaceKind = "all" | "documents" | "stamps" | "pact";
const categories: Array<{ id: MarketplaceKind; label: string }> = [
  { id: "all", label: "Tout explorer" },
  { id: "documents", label: "Modèles documentaires" },
  { id: "stamps", label: "Tampons & cachets" },
  { id: "pact", label: "Format .pact" },
];

const categoryLabels: Record<DocumentTemplateCategory, string> = {
  invoice: "Facture", receipt: "Reçu", quote: "Devis", purchase_order: "Bon de commande",
  deposit_slip: "Bordereau", voucher: "Bon", coupon: "Coupon",
  administrative: "Administratif", delivery_note: "Livraison",
};

export default async function MarketplacePage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ q?: string; type?: string }>;
}) {
  const [{ organizationId }, filters] = await Promise.all([params, searchParams]);
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role,status")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();

  const { data: communityPackages } = await supabase.from("marketplace_pact_packages")
    .select("id,title,description,creator_name,category,version,license,download_count,published_at")
    .eq("status", "published").order("published_at", { ascending: false }).limit(60);


  const type: MarketplaceKind = categories.some((item) => item.id === filters.type)
    ? filters.type as MarketplaceKind : "all";
  const query = (filters.q ?? "").trim().slice(0, 80).toLocaleLowerCase("fr");
  const docs = documentTemplates.filter((item) => !query
    || [item.name, item.description, categoryLabels[item.category]].some((value) => value.toLocaleLowerCase("fr").includes(query)));
  const stamps = stampTemplatePresets.filter((item) => !query
    || [item.name, item.topLine, item.centerText, item.bottomLine].some((value) => value.toLocaleLowerCase("fr").includes(query)));
  const showDocs = type === "all" || type === "documents";
  const showStamps = type === "all" || type === "stamps";
  const showPact = type === "all" || type === "pact";
  const canManageFinance = ["owner", "admin", "manager"].includes(membership.role);
  const { data: publishedPackages } = await supabase.from("marketplace_pact_packages")
    .select("id,title,description,creator_name,category,version,license,download_count,published_at")
    .eq("status", "published").order("published_at", { ascending: false }).limit(48);

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name}
    active="marketplace" canManageFinance={canManageFinance}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA / ÉCOSYSTÈME</p>
        <h1>Marketplace</h1>
        <p>Découvrez les ressources natives de Pactora, installez des paquets .pact partagés par la communauté ou publiez vos propres créations vérifiées.</p>
      </section>

      <section className="workspace-section">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><p className="eyebrow">CATALOGUE OFFICIEL</p><h2 className="text-xl font-semibold">Trouver une ressource</h2></div>
          <span className="text-sm opacity-70">{documentTemplates.length} modèles · {stampTemplatePresets.length} cachets</span>
        </div>
        <form action={`/app/${organizationId}/marketplace`} method="get" className="mt-5 flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="marketplace-search">Rechercher une ressource</label>
          <input id="marketplace-search" name="q" defaultValue={filters.q ?? ""} placeholder="Rechercher un modèle, un cachet…" className="min-w-0 flex-1 rounded-xl border px-4 py-3" />
          <input type="hidden" name="type" value={type} />
          <button className="rounded-xl border px-5 py-3 font-semibold" type="submit">Rechercher</button>
        </form>
        <nav aria-label="Catégories du marketplace" className="mt-4 flex flex-wrap gap-2">
          {categories.map((item) => <Link key={item.id}
            href={`/app/${organizationId}/marketplace?type=${item.id}${query ? `&q=${encodeURIComponent(filters.q ?? "")}` : ""}`}
            aria-current={type === item.id ? "page" : undefined}
            className={type === item.id ? "rounded-full border px-4 py-2 text-sm font-semibold" : "rounded-full border px-4 py-2 text-sm opacity-75"}>
            {item.label}
          </Link>)}
        </nav>
      </section>

      {showDocs ? <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">DOCUMENT DESIGN SYSTEM</p><h2>Modèles de documents</h2></div><span>{docs.length} résultat(s)</span></div>
        {docs.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {docs.slice(0, 36).map((item) => <article key={item.id} className="file-card flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold uppercase tracking-wide opacity-65">{categoryLabels[item.category]}</span><span className="text-xs opacity-60">Natif Pactora</span></div>
            <div className="rounded-lg border p-4" style={{ background: item.paper, color: item.accent, borderColor: item.muted }}>
              <div className="text-xs font-bold tracking-widest">{item.header === "centered" ? "PACTORA" : "DOCUMENT"}</div>
              <div className="my-3 h-px" style={{ background: item.accent }} />
              <div className="text-lg font-semibold">{item.name}</div>
              <div className="mt-2 text-xs" style={{ color: item.muted }}>Référence · Date · Client</div>
              <div className="mt-4 grid grid-cols-3 gap-1"><i className="h-2 rounded" style={{ background: item.accent }} /><i className="h-2 rounded bg-current opacity-15" /><i className="h-2 rounded bg-current opacity-10" /></div>
            </div>
            <div><h3 className="font-semibold">{item.name}</h3><p className="mt-1 text-sm opacity-75">{item.description}</p></div>
            <Link className="quiet-button mt-auto" href={`/app/${organizationId}#create-document`}>Ouvrir l’atelier documentaire ↗</Link>
          </article>)}
        </div> : <p className="workspace-empty">Aucun modèle ne correspond à cette recherche.</p>}
        {docs.length > 36 ? <p className="mt-4 text-sm opacity-70">36 modèles affichés sur {docs.length}. Affinez la recherche pour retrouver les autres variantes.</p> : null}
      </section> : null}

      {showStamps ? <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">STAMP DESIGN SYSTEM</p><h2>Tampons & cachets</h2></div><span>{stamps.length} résultat(s)</span></div>
        {stamps.length ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stamps.slice(0, 24).map((item) => <article key={item.id} className="file-card flex flex-col gap-3">
            <div className="flex min-h-28 items-center justify-center rounded-xl border p-4">
              <div className={item.shape === "circle" ? "flex h-24 w-24 flex-col items-center justify-center rounded-full border-2 text-center" : item.shape === "oval" ? "flex h-16 w-36 flex-col items-center justify-center rounded-[50%] border-2 text-center" : "flex min-h-16 w-40 flex-col items-center justify-center rounded-md border-2 text-center"}
                style={{ borderColor: item.color === "red" ? "#b64242" : item.color === "green" ? "#28734e" : "#314c70", color: item.color === "red" ? "#b64242" : item.color === "green" ? "#28734e" : "#314c70" }}>
                <span className="text-[8px] font-bold tracking-wide">{item.topLine}</span><strong className="text-xs">{item.centerText}</strong><span className="text-[8px]">{item.bottomLine}</span>
              </div>
            </div>
            <h3 className="font-semibold">{item.name}</h3>
            <Link className="quiet-button mt-auto" href={`/app/${organizationId}/stamps`}>Ouvrir Stamp Studio ↗</Link>
          </article>)}
        </div> : <p className="workspace-empty">Aucun cachet ne correspond à cette recherche.</p>}
        {stamps.length > 24 ? <p className="mt-4 text-sm opacity-70">24 cachets affichés sur {stamps.length}.</p> : null}
      </section> : null}

      {showPact ? <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">FORMAT NATIF OUVERT</p><h2>Le format .pact</h2></div><span>V1 disponible</span></div>
        <div className="file-card flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div><h3 className="text-lg font-semibold">Paquets documentaires portables</h3><p className="mt-1 max-w-2xl text-sm opacity-75">Importez un document .pact, contrôlez son manifeste et ses ressources, prévisualisez-le puis conservez son fichier natif dans le coffre privé de votre organisation.</p><p className="mt-2 text-xs opacity-60">Aucun code exécutable ni ressource distante n’est lancé à l’import.</p></div>
          <Link className="quiet-button shrink-0" href={`/app/${organizationId}/documents/pact/import`}>Importer un .pact ↗</Link>
        </div>
        <CommunityMarketplace organizationId={organizationId} listings={(publishedPackages ?? []) as Array<{
          id: string; title: string; description: string; creator_name: string; category: string;
          version: string; license: string; download_count: number | string; published_at: string;
        }>} canPublish={canManageFinance} />
      </section> : null}

      {showPact ? <MarketplaceStudio
        organizationId={organizationId}
        canPublish={canManageFinance}
        listings={(communityPackages ?? []).map((item) => ({
          ...item,
          download_count: Number(item.download_count ?? 0),
        }))}
      /> : null}
    </main>
  </WorkspaceShell>;
}
