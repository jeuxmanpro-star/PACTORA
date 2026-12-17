"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useState } from "react";
import {
  bulkUpdatePersonalDocumentLifecycleAction,
  deletePersonalDocumentViewAction,
  savePersonalDocumentViewAction,
  type PersonalBulkLifecycleState,
  type PersonalSavedViewActionState,
} from "./actions";

type PersonalDocument = {
  id: string;
  title: string;
  category: string;
  expires_on: string | null;
  updated_at: string;
};
type SavedFilters = { query?: string; category?: string; expiry?: ExpiryFilter; sort?: SortOrder };
type SavedView = { id: string; name: string; document_mode: string; filters: unknown };
type ExpiryFilter = "all" | "expiring" | "expired" | "no-date";
type SortOrder = "recent" | "oldest" | "title";

const categoryLabels: Record<string, string> = {
  identity: "Identité", education: "Études", employment: "Emploi", finance: "Finances",
  health_admin: "Administratif santé", housing: "Logement", legal: "Juridique",
  certificate: "Attestations", other: "Autre",
};
const expiryLabels: Record<ExpiryFilter, string> = {
  all: "Toutes les échéances", expiring: "Expire sous 30 jours",
  expired: "Déjà expiré", "no-date": "Sans date d’expiration",
};
const initialSavedViewState: PersonalSavedViewActionState = {};
const initialBulkState: PersonalBulkLifecycleState = {};

function readSavedFilters(value: unknown): SavedFilters {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const filters = value as Record<string, unknown>;
  return {
    query: typeof filters.query === "string" ? filters.query : "",
    category: typeof filters.category === "string" ? filters.category : "all",
    expiry: ["all","expiring","expired","no-date"].includes(String(filters.expiry))
      ? filters.expiry as ExpiryFilter : "all",
    sort: ["recent","oldest","title"].includes(String(filters.sort))
      ? filters.sort as SortOrder : "recent",
  };
}

export function PersonalDocumentList({
  documents, mode, savedViews = [],
}: {
  documents: PersonalDocument[];
  mode: "active" | "archived";
  savedViews?: SavedView[];
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [expiry, setExpiry] = useState<ExpiryFilter>("all");
  const [sort, setSort] = useState<SortOrder>("recent");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [savedViewState, saveViewAction, savingView] = useActionState(savePersonalDocumentViewAction, initialSavedViewState);
  const [bulkState, bulkAction, updatingBulk] = useActionState(bulkUpdatePersonalDocumentLifecycleAction, initialBulkState);

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const categories = [...new Set(documents.map((document) => document.category))].sort();

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("fr");
    return documents.filter((document) => {
      const matchesQuery = !normalizedQuery ||
        document.title.toLocaleLowerCase("fr").includes(normalizedQuery) ||
        (categoryLabels[document.category] ?? document.category).toLocaleLowerCase("fr").includes(normalizedQuery);
      const matchesCategory = category === "all" || document.category === category;
      const matchesExpiry = mode === "archived" || expiry === "all" ||
        (expiry === "no-date" && !document.expires_on) ||
        (expiry === "expired" && Boolean(document.expires_on && document.expires_on < today)) ||
        (expiry === "expiring" && Boolean(document.expires_on && document.expires_on >= today && document.expires_on <= cutoff));
      return matchesQuery && matchesCategory && matchesExpiry;
    }).sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title, "fr");
      const difference = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
      return sort === "recent" ? -difference : difference;
    });
  }, [documents, query, category, expiry, sort, mode, today, cutoff]);

  const visibleIds = filtered.map((document) => document.id);
  const selectedVisibleIds = selectedIds.filter((id) => visibleIds.includes(id));
  const selectionLimit = 100;
  const selectAllIds = visibleIds.slice(0, selectionLimit);
  const allVisibleSelected = selectAllIds.length > 0 && selectAllIds.every((id) => selectedVisibleIds.includes(id));
  const hasFilters = Boolean(query.trim()) || category !== "all" || (mode === "active" && expiry !== "all") || sort !== "recent";
  const modeViews = savedViews.filter((view) => view.document_mode === mode);

  useEffect(() => {
    if (bulkState.success) setSelectedIds([]);
  }, [bulkState]);

  function applySavedView(view: SavedView) {
    const filters = readSavedFilters(view.filters);
    setQuery(filters.query ?? "");
    setCategory(filters.category ?? "all");
    setExpiry(filters.expiry ?? "all");
    setSort(filters.sort ?? "recent");
    setSelectedIds([]);
  }

  function resetFilters() {
    setQuery(""); setCategory("all"); setExpiry("all"); setSort("recent"); setSelectedIds([]);
  }

  return (
    <div className="personal-document-browser">
      <section className="personal-saved-views" aria-label="Vues enregistrées">
        <div className="personal-saved-views-heading"><div><span>VUES PERSONNELLES</span><strong>Mes vues enregistrées</strong></div><small>{modeViews.length} enregistrée(s)</small></div>
        {modeViews.length ? <div className="personal-saved-view-list">
          {modeViews.map((view) => <div className="personal-saved-view" key={view.id}>
            <button type="button" onClick={() => applySavedView(view)}>{view.name}</button>
            <form action={deletePersonalDocumentViewAction}>
              <input type="hidden" name="viewId" value={view.id} />
              <button type="submit" aria-label={`Supprimer la vue ${view.name}`} title="Supprimer cette vue">×</button>
            </form>
          </div>)}
        </div> : <p className="personal-saved-views-empty">Enregistrez vos filtres fréquents pour les retrouver rapidement.</p>}
        <form action={saveViewAction} className="personal-save-view-form">
          <input type="hidden" name="mode" value={mode} />
          <input type="hidden" name="query" value={query} />
          <input type="hidden" name="category" value={category} />
          <input type="hidden" name="expiry" value={mode === "active" ? expiry : "all"} />
          <input type="hidden" name="sort" value={sort} />
          <label className="sr-only" htmlFor={`saved-view-name-${mode}`}>Nom de la vue</label>
          <input id={`saved-view-name-${mode}`} name="name" maxLength={48} required placeholder="Nommer cette vue…" />
          <button type="submit" disabled={savingView}>{savingView ? "Enregistrement…" : "Enregistrer les filtres"}</button>
        </form>
        {savedViewState.error ? <p className="auth-error" role="alert">{savedViewState.error}</p> : null}
        {savedViewState.success ? <p className="personal-action-success" role="status">{savedViewState.success}</p> : null}
      </section>

      <div className="personal-document-filters" role="search" aria-label={mode === "archived" ? "Rechercher dans les archives" : "Rechercher dans les documents"}>
        <label className="personal-document-search"><span>Rechercher</span><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setSelectedIds([]); }} placeholder="Nom ou catégorie…" /></label>
        <label><span>Catégorie</span><select value={category} onChange={(event) => { setCategory(event.target.value); setSelectedIds([]); }}>
          <option value="all">Toutes les catégories</option>
          {categories.map((value) => <option key={value} value={value}>{categoryLabels[value] ?? value}</option>)}
        </select></label>
        {mode === "active" ? <label><span>Échéance</span><select value={expiry} onChange={(event) => { setExpiry(event.target.value as ExpiryFilter); setSelectedIds([]); }}>
          {Object.entries(expiryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label> : null}
        <label><span>Trier</span><select value={sort} onChange={(event) => { setSort(event.target.value as SortOrder); setSelectedIds([]); }}>
          <option value="recent">Plus récents</option><option value="oldest">Plus anciens</option><option value="title">Nom A → Z</option>
        </select></label>
      </div>

      <div className="personal-document-results" aria-live="polite">
        <span>{filtered.length} résultat(s) sur {documents.length}</span>
        {hasFilters ? <button type="button" className="personal-document-reset" onClick={resetFilters}>Réinitialiser</button> : null}
      </div>

      {filtered.length ? <form action={bulkAction} className="personal-bulk-form">
        <input type="hidden" name="intent" value={mode === "active" ? "archive" : "restore"} />
        <div className="personal-bulk-toolbar">
          <label><input type="checkbox" checked={allVisibleSelected} onChange={(event) => setSelectedIds(event.target.checked ? selectAllIds : [])} /> Sélectionner {filtered.length > selectionLimit ? "les 100 premiers" : "tous les"} résultats</label>
          <span>{selectedVisibleIds.length} sélectionné(s) · maximum 100 par opération</span>
          <button type="submit" disabled={!selectedVisibleIds.length || updatingBulk}>
            {updatingBulk ? "Traitement…" : mode === "active" ? "Archiver la sélection" : "Restaurer la sélection"}
          </button>
        </div>
        {filtered.map((document) => {
          const isExpired = Boolean(document.expires_on && document.expires_on < today);
          return <article className="personal-bulk-document" key={document.id}>
            <label className="personal-bulk-select"><input type="checkbox" name="documentIds" value={document.id} checked={selectedIds.includes(document.id)} disabled={!selectedIds.includes(document.id) && selectedIds.length >= selectionLimit} onChange={(event) => setSelectedIds((current) => event.target.checked ? (current.length >= selectionLimit ? current : [...current, document.id]) : current.filter((id) => id !== document.id))} /><span className="sr-only">Sélectionner {document.title}</span></label>
            <Link className="file-card" href={`/app/personal/${document.id}`}>
              {mode === "active" ? <span className="file-icon">DOC</span> : null}
              <div><h3>{document.title}</h3><p>{categoryLabels[document.category] ?? "Autre"} · {mode === "archived" ? "Archivé" : document.expires_on ? `Expire le ${new Date(document.expires_on + "T00:00:00").toLocaleDateString("fr-FR")}` : "Sans date d’expiration"}</p></div>
              <span className="file-open">{mode === "archived" ? "Consulter ↗" : isExpired ? "Expiré" : "Ouvrir ↗"}</span>
            </Link>
          </article>;
        })}
        {bulkState.error ? <p className="auth-error" role="alert">{bulkState.error}</p> : null}
        {bulkState.success ? <p className="personal-action-success" role="status">{bulkState.success}</p> : null}
      </form> : <div className="workspace-empty personal-document-no-results">
        <h3>{documents.length ? "Aucun document ne correspond." : "Aucun document."}</h3>
        <p>{documents.length ? "Modifiez les filtres ou la recherche pour retrouver un document." : "Les documents ajoutés apparaîtront ici."}</p>
        {hasFilters ? <button type="button" className="quiet-button" onClick={resetFilters}>Effacer les filtres</button> : null}
      </div>}
    </div>
  );
}
