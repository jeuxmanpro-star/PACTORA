"use client";

import { useMemo, useState } from "react";
import type { FeedbackStatus } from "@/lib/feedback";

export type FeedbackInboxEntry = {
  id: string;
  category: string;
  rating: number;
  message: string;
  status: FeedbackStatus;
  created_at: string;
  page_path: string | null;
};

const statusOptions: Array<{ value: FeedbackStatus | "all"; label: string }> = [
  { value: "all", label: "Tous les retours" },
  { value: "new", label: "Nouveaux" },
  { value: "reviewing", label: "En cours d’examen" },
  { value: "resolved", label: "Traités" },
  { value: "closed", label: "Clôturés" },
];
const labels: Record<FeedbackStatus, string> = {
  new: "Reçu",
  reviewing: "En cours d’examen",
  resolved: "Traité",
  closed: "Clôturé",
};
const categories: Record<string, string> = {
  bug: "Problème",
  idea: "Idée",
  usability: "Expérience",
  other: "Autre",
};

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date)
    : "Date indisponible";
}

export function FeedbackInbox({ organizationId, initialEntries }: {
  organizationId: string;
  initialEntries: FeedbackInboxEntry[];
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [filter, setFilter] = useState<FeedbackStatus | "all">("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const visibleEntries = useMemo(
    () => filter === "all" ? entries : entries.filter((entry) => entry.status === filter),
    [entries, filter],
  );
  const counts = useMemo(() => ({
    new: entries.filter((entry) => entry.status === "new").length,
    reviewing: entries.filter((entry) => entry.status === "reviewing").length,
    resolved: entries.filter((entry) => entry.status === "resolved").length,
    closed: entries.filter((entry) => entry.status === "closed").length,
  }), [entries]);

  async function changeStatus(id: string, status: FeedbackStatus) {
    if (savingId) return;
    const previous = entries.find((entry) => entry.id === id)?.status;
    if (!previous || previous === status) return;
    setSavingId(id);
    setError("");
    setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, status } : entry));
    try {
      const response = await fetch(`/api/organizations/${organizationId}/feedback`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ feedbackId: id, status }),
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);
      const result = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      if (!response.ok || result.saved !== true || result.status !== status) {
        throw new Error(typeof result.error === "string" ? result.error : "Le statut n’a pas pu être enregistré.");
      }
    } catch (cause) {
      setEntries((current) => current.map((entry) => entry.id === id ? { ...entry, status: previous } : entry));
      setError(cause instanceof Error ? cause.message : "Mise à jour impossible. Réessayez.");
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section className="feedback-inbox" aria-labelledby="feedback-inbox-title">
      <header className="feedback-inbox-heading">
        <div><p className="eyebrow">ESPACE ADMINISTRATEUR</p><h2 id="feedback-inbox-title">Boîte de réception des retours</h2>
          <p>Examinez les retours des membres et mettez à jour leur état de traitement.</p></div>
        <span>{entries.length} / 100 récents</span>
      </header>
      <div className="feedback-inbox-stats" aria-label="Répartition des retours">
        <div><strong>{counts.new}</strong><span>Nouveaux</span></div>
        <div><strong>{counts.reviewing}</strong><span>En examen</span></div>
        <div><strong>{counts.resolved}</strong><span>Traités</span></div>
        <div><strong>{counts.closed}</strong><span>Clôturés</span></div>
      </div>
      <label className="feedback-inbox-filter">Filtrer les retours
        <select value={filter} onChange={(event) => setFilter(event.target.value as FeedbackStatus | "all")}>
          {statusOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </label>
      {error && <p className="feedback-error" role="alert">{error}</p>}
      {visibleEntries.length === 0 ? (
        <div className="feedback-history-empty"><span aria-hidden="true">✓</span><strong>Aucun retour dans cette catégorie.</strong><p>Les nouveaux messages apparaîtront ici dès leur envoi.</p></div>
      ) : (
        <ol className="feedback-inbox-list">
          {visibleEntries.map((entry) => (
            <li key={entry.id}>
              <div className="feedback-inbox-meta">
                <span className="feedback-category">{categories[entry.category] ?? "Autre"}</span>
                <time dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                <span className="feedback-inbox-rating" aria-label={`Note ${entry.rating} sur 5`}>{entry.rating}/5</span>
              </div>
              <p className="feedback-inbox-message">{entry.message}</p>
              {entry.page_path && <small className="feedback-inbox-path">Page concernée : {entry.page_path}</small>}
              <label className="feedback-inbox-status">État du traitement
                <select value={entry.status} disabled={savingId !== null} onChange={(event) => void changeStatus(entry.id, event.target.value as FeedbackStatus)}>
                  {statusOptions.filter((option): option is { value: FeedbackStatus; label: string } => option.value !== "all").map((option) => (
                    <option value={option.value} key={option.value}>{option.label}</option>
                  ))}
                </select>
                {savingId === entry.id && <small role="status">Enregistrement…</small>}
              </label>
            </li>
          ))}
        </ol>
      )}
      <p className="feedback-inbox-note">Affichage limité aux 100 retours les plus récents de cet espace. Les changements de statut sont inscrits au journal d’activité.</p>
    </section>
  );
}
