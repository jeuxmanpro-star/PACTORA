import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { UploadDocumentForm } from "./upload-form";
import { DocumentLifecycleActions } from "./document-lifecycle-actions";

const DOCUMENT_TYPES = ["quote", "invoice", "receipt", "contract", "purchase_order", "delivery_note", "identity", "other"] as const;
const PAGE_SIZE = 20;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safePage(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10_000) : 1;
}

function documentTypeLabel(value: string): string {
  return ({
    quote: "Devis", invoice: "Facture", receipt: "Reçu", contract: "Contrat",
    purchase_order: "Bon de commande", delivery_note: "Bon de livraison",
    identity: "Pièce d’identité", other: "Autre",
  } as Record<string, string>)[value] ?? "Autre";
}

export default async function PrivateFilesPage({ params, searchParams }: {
  params: Promise<{ organizationId: string }>;
  searchParams: SearchParams;
}) {
  const [{ organizationId }, rawSearch] = await Promise.all([params, searchParams]);
  const query = first(rawSearch.q).trim().slice(0, 100);
  const requestedStatus = first(rawSearch.status);
  const status = ["active", "archived"].includes(requestedStatus) ? requestedStatus : "all";
  const requestedType = first(rawSearch.type);
  const documentType = DOCUMENT_TYPES.includes(requestedType as typeof DOCUMENT_TYPES[number]) ? requestedType : "all";
  const requestedSort = first(rawSearch.sort);
  const sort = ["recent", "oldest", "title"].includes(requestedSort) ? requestedSort : "recent";
  const page = safePage(first(rawSearch.page));

  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("role, status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization) redirect("/app");

  const activeMember = membership?.status === "active";
  const canViewAudit = activeMember && ["owner", "admin"].includes(membership.role);
  const canManageFinance = activeMember && ["owner", "admin", "manager"].includes(membership.role);
  const canEditFiles = activeMember && membership.role !== "viewer";
  const canChange = (createdBy: string) => canManageFinance || createdBy === auth.user.id;

  let documentsQuery = supabase.from("documents")
    .select("id, title, document_type, status, updated_at, created_by, archived_at", { count: "exact" })
    .eq("organization_id", organizationId);

  if (status !== "all") documentsQuery = documentsQuery.eq("status", status);
  if (documentType !== "all") documentsQuery = documentsQuery.eq("document_type", documentType);
  if (query) documentsQuery = documentsQuery.ilike("title", `%${query.replace(/[%_]/g, "")}%`);

  const orderColumn = sort === "title" ? "title" : "updated_at";
  const { data: documents, error, count } = await documentsQuery
    .order(orderColumn, { ascending: sort === "oldest" || sort === "title" })
    .order("id", { ascending: true })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const total = count ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const buildHref = (nextPage: number) => {
    const values = new URLSearchParams();
    if (query) values.set("q", query);
    if (status !== "all") values.set("status", status);
    if (documentType !== "all") values.set("type", documentType);
    if (sort !== "recent") values.set("sort", sort);
    if (nextPage > 1) values.set("page", String(nextPage));
    const suffix = values.toString();
    return `/app/${organizationId}/files${suffix ? `?${suffix}` : ""}`;
  };

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="files" canViewAudit={canViewAudit} canManageTeam={canViewAudit} canManageFinance={canManageFinance}>
    <main className="workspace-content">
      <section className="workspace-intro">
        <p className="eyebrow">{organization.name} / COFFRE PRIVÉ</p>
        <h1>Centre documentaire.</h1>
        <p>Retrouvez, classez et contrôlez vos documents. Les versions restent immuables ; l’archivage suspend les téléchargements sans supprimer les originaux.</p>
      </section>

      {canEditFiles ? <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">AJOUTER UN FICHIER</p><h2>Importer un document</h2></div><Link className="quiet-button" href={`/app/${organizationId}`}>Retour à l&apos;espace</Link></div>
        <div className="workspace-create"><UploadDocumentForm organizationId={organizationId} /></div>
      </section> : <section className="workspace-section"><p className="team-governance-note">Votre rôle permet de consulter le coffre privé, mais pas d’y ajouter de fichiers.</p></section>}

      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">RECHERCHE DOCUMENTAIRE</p><h2>Bibliothèque</h2></div>
          <span>{total} résultat{total > 1 ? "s" : ""}</span>
        </div>
        <form method="get" className="document-filter-bar">
          <label className="document-search-field">Rechercher par titre
            <input type="search" name="q" value={query} maxLength={100} placeholder="Ex. contrat fournisseur, facture…" />
          </label>
          <label>État
            <select name="status" defaultValue={status}>
              <option value="all">Tous les états</option><option value="active">Actifs</option><option value="archived">Archivés</option>
            </select>
          </label>
          <label>Type
            <select name="type" defaultValue={documentType}>
              <option value="all">Tous les types</option>
              <option value="quote">Devis</option><option value="invoice">Facture</option><option value="receipt">Reçu</option>
              <option value="contract">Contrat</option><option value="purchase_order">Bon de commande</option>
              <option value="delivery_note">Bon de livraison</option><option value="identity">Pièce d’identité</option><option value="other">Autre</option>
            </select>
          </label>
          <label>Tri
            <select name="sort" defaultValue={sort}>
              <option value="recent">Plus récents</option><option value="oldest">Plus anciens</option><option value="title">Titre A–Z</option>
            </select>
          </label>
          <div className="document-filter-actions"><button className="sales-submit" type="submit">Filtrer</button><Link className="quiet-button" href={`/app/${organizationId}/files`}>Réinitialiser</Link></div>
        </form>

        {error ? <p className="auth-error">Impossible de charger le coffre documentaire. Vérifiez vos droits et les migrations.</p>
          : documents && documents.length ? <>
            <div className="file-list">
              {documents.map((document) => {
                const archived = document.status === "archived";
                return <article className="file-card document-library-card" key={document.id}>
                  <span className="file-icon">{archived ? "ARC" : "DOC"}</span>
                  <div className="document-library-main">
                    <h3>{document.title}</h3>
                    <p>{documentTypeLabel(document.document_type)} · {archived ? `Archivé le ${document.archived_at ? new Date(document.archived_at).toLocaleDateString("fr-FR") : "—"}` : `Mis à jour le ${new Date(document.updated_at).toLocaleDateString("fr-FR")}`}</p>
                    <span className={archived ? "document-state document-state--archived" : "document-state"}>{archived ? "Archivé · téléchargements suspendus" : "Actif · accès privé"}</span>
                  </div>
                  <Link className="file-open" href={`/app/${organizationId}/files/${document.id}`}>Consulter ↗</Link>
                  {canChange(document.created_by) && <DocumentLifecycleActions organizationId={organizationId} documentId={document.id} archived={archived} />}
                </article>;
              })}
            </div>
            <nav className="document-pagination" aria-label="Pagination des documents">
              <span>Page {page} sur {pageCount}</span>
              <div>
                {page > 1 ? <Link className="quiet-button" href={buildHref(page - 1)}>Précédent</Link> : <span className="quiet-button is-disabled">Précédent</span>}
                {page < pageCount ? <Link className="quiet-button" href={buildHref(page + 1)}>Suivant</Link> : <span className="quiet-button is-disabled">Suivant</span>}
              </div>
            </nav>
          </> : <div className="workspace-empty"><h3>{query || status !== "all" || documentType !== "all" ? "Aucun document correspondant." : "Le coffre est vide."}</h3><p>{query || status !== "all" || documentType !== "all" ? "Modifiez les filtres ou réinitialisez la recherche." : "Ajoutez votre premier fichier pour commencer à constituer votre archive privée."}</p></div>}
      </section>
    </main>
  </WorkspaceShell>;
}
