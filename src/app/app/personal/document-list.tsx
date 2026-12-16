"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

type PersonalDocument = {
  id: string;
  title: string;
  category: string;
  expires_on: string | null;
  updated_at: string;
};

type ExpiryFilter = "all" | "expiring" | "expired" | "no-date";
type SortOrder = "recent" | "oldest" | "title";

const categoryLabels: Record<string, string> = {
  identity: "Identité",
  education: "Études",
  employment: "Emploi",
  finance: "Finances",
  health_admin: "Administratif santé",
  housing: "Logement",
  legal: "Juridique",
  certificate: "Attestations",
  other: "Autre",
};

const expiryLabels: Record<ExpiryFilter, string> = {
  all: "Toutes les échéances",
  expiring: "Expire sous 30 jours",
  expired: "Déjà expiré",
  "no-date": "Sans date d’expiration",
};

export function PersonalDocumentList({
  documents,
  mode,
}: {
  documents: PersonalDocument[];
  mode: "active" | "archived";
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [expiry, setExpiry] = useState<ExpiryFilter>("all");
  const [sort, setSort] = useState<SortOrder>("recent");

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const categories = [...new Set(documents.map((document) => document.category))].sort();

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("fr");
    return documents
      .filter((document) => {
        const matchesQuery =
          !normalizedQuery ||
          document.title.toLocaleLowerCase("fr").includes(normalizedQuery) ||
          (categoryLabels[document.category] ?? document.category).toLocaleLowerCase("fr").includes(normalizedQuery);
        const matchesCategory = category === "all" || document.category === category;
        const matchesExpiry =
          mode === "archived" ||
          expiry === "all" ||
          (expiry === "no-date" && !document.expires_on) ||
          (expiry === "expired" && Boolean(document.expires_on && document.expires_on < today)) ||
          (expiry === "expiring" && Boolean(document.expires_on && document.expires_on >= today && document.expires_on <= cutoff));
        return matchesQuery && matchesCategory && matchesExpiry;
      })
      .sort((a, b) => {
        if (sort === "title") return a.title.localeCompare(b.title, "fr");
        const difference = new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime();
        return sort === "recent" ? -difference : difference;
      });
  }, [documents, query, category, expiry, sort, mode, today, cutoff]);

  const hasFilters = Boolean(query.trim()) || category !== "all" || (mode === "active" && expiry !== "all");

  return (
    <div className="personal-document-browser">
      <div className="personal-document-filters" role="search" aria-label={mode === "archived" ? "Rechercher dans les archives" : "Rechercher dans les documents"}>
        <label className="personal-document-search">
          <span>Rechercher</span>
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom ou catégorie…" />
        </label>
        <label>
          <span>Catégorie</span>
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="all">Toutes les catégories</option>
            {categories.map((value) => <option key={value} value={value}>{categoryLabels[value] ?? value}</option>)}
          </select>
        </label>
        {mode === "active" ? (
          <label>
            <span>Échéance</span>
            <select value={expiry} onChange={(event) => setExpiry(event.target.value as ExpiryFilter)}>
              {Object.entries(expiryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ) : null}
        <label>
          <span>Trier</span>
          <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)}>
            <option value="recent">Plus récents</option>
            <option value="oldest">Plus anciens</option>
            <option value="title">Nom A → Z</option>
          </select>
        </label>
      </div>
      <div className="personal-document-results" aria-live="polite">
        <span>{filtered.length} résultat(s) sur {documents.length}</span>
        {hasFilters ? <button type="button" className="personal-document-reset" onClick={() => { setQuery(""); setCategory("all"); setExpiry("all"); setSort("recent"); }}>Réinitialiser</button> : null}
      </div>
      {filtered.length ? (
        <div className="file-list">
          {filtered.map((document) => {
            const isExpired = Boolean(document.expires_on && document.expires_on < today);
            return (
              <Link className="file-card" href={`/app/personal/${document.id}`} key={document.id}>
                {mode === "active" ? <span className="file-icon">DOC</span> : null}
                <div>
                  <h3>{document.title}</h3>
                  <p>{categoryLabels[document.category] ?? "Autre"} · {mode === "archived" ? "Archivé" : document.expires_on ? `Expire le ${new Date(document.expires_on + "T00:00:00").toLocaleDateString("fr-FR")}` : "Sans date d’expiration"}</p>
                </div>
                <span className="file-open">{mode === "archived" ? "Consulter ↗" : isExpired ? "Expiré" : "Ouvrir ↗"}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="workspace-empty personal-document-no-results">
          <h3>{documents.length ? "Aucun document ne correspond." : "Aucun document."}</h3>
          <p>{documents.length ? "Modifiez les filtres ou la recherche pour retrouver un document." : "Les documents ajoutés apparaîtront ici."}</p>
          {hasFilters ? <button type="button" className="quiet-button" onClick={() => { setQuery(""); setCategory("all"); setExpiry("all"); }}>Effacer les filtres</button> : null}
        </div>
      )}
    </div>
  );
}
