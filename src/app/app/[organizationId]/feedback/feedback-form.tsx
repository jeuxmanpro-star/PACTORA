"use client";

import { useState } from "react";

type FeedbackEntry = {
  id: string;
  category: "bug" | "idea" | "usability" | "other";
  rating: number;
  message: string;
  status: "new" | "reviewing" | "resolved" | "closed";
  created_at: string;
  page_path: string | null;
};

const categories = [
  { value: "bug", label: "Signaler un problème" },
  { value: "idea", label: "Proposer une idée" },
  { value: "usability", label: "Améliorer l’expérience" },
  { value: "other", label: "Autre retour" },
] as const;

const categoryLabels: Record<FeedbackEntry["category"], string> = {
  bug: "Problème", idea: "Idée", usability: "Expérience", other: "Autre",
};
const feedbackStatuses = ["new", "reviewing", "resolved", "closed"] as const;
const statusLabels: Record<FeedbackEntry["status"], string> = {
  new: "Reçu", reviewing: "En cours d’examen", resolved: "Traité", closed: "Clôturé",
};
type FeedbackInitial = Omit<FeedbackEntry, "category" | "status"> & { category: string; status: string };

function formatFeedbackDate(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date indisponible";
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function FeedbackForm({ organizationId, initialFeedback }: {
  organizationId: string;
  initialFeedback: FeedbackInitial[];
}) {
  const [category, setCategory] = useState<FeedbackEntry["category"]>("usability");
  const [rating, setRating] = useState(4);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [history, setHistory] = useState<FeedbackEntry[]>(() => initialFeedback.map((entry) => ({
    ...entry,
    category: categories.some((item) => item.value === entry.category) ? entry.category as FeedbackEntry["category"] : "other",
    status: feedbackStatuses.includes(entry.status as FeedbackEntry["status"]) ? entry.status as FeedbackEntry["status"] : "new",
  })));
  const remaining = 3000 - message.length;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || message.trim().length < 10) return;
    setBusy(true);
    setError("");
    setSuccess(false);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, rating, message, pagePath: window.location.pathname }),
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);
      const result = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : "Enregistrement impossible. Réessayez.");
      if (typeof result.feedbackId === "string" && typeof result.createdAt === "string") {
        const createdEntry: FeedbackEntry = {
          id: result.feedbackId,
          category,
          rating,
          message: message.trim(),
          status: "new",
          created_at: result.createdAt,
          page_path: window.location.pathname,
        };
        setHistory((current): FeedbackEntry[] => [createdEntry, ...current].slice(0, 10));
      }
      setMessage("");
      setSuccess(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Votre retour n’a pas pu être envoyé.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="feedback-layout">
      <section className="feedback-card">
        <div className="feedback-card-heading">
          <span className="feedback-symbol" aria-hidden="true">✳</span>
          <div><h2>Partager un retour</h2><p>Votre retour est rattaché à cet espace. Vous seul pouvez consulter vos messages depuis cet écran.</p></div>
        </div>
        <form onSubmit={submit}>
          <label className="feedback-field">Type de retour
            <select value={category} onChange={(event) => setCategory(event.target.value as FeedbackEntry["category"])} disabled={busy}>
              {categories.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
            </select>
          </label>
          <fieldset className="feedback-rating">
            <legend>Comment évaluez-vous votre expérience ?</legend>
            <div role="group" aria-label="Note de 1 à 5">
              {[1, 2, 3, 4, 5].map((value) => (
                <button type="button" key={value} aria-pressed={rating === value} onClick={() => setRating(value)} disabled={busy} className={rating >= value ? "is-active" : ""}>
                  {value}<span className="sr-only"> sur 5</span>
                </button>
              ))}
            </div>
            <small>{["", "Très difficile", "Difficile", "Correcte", "Bonne", "Excellente"][rating]}</small>
          </fieldset>
          <label className="feedback-field" htmlFor="pactora-feedback-message">Votre message
            <textarea id="pactora-feedback-message" value={message} onChange={(event) => setMessage(event.target.value)} minLength={10} maxLength={3000} rows={6}
              placeholder="Décrivez le problème rencontré, l’idée que vous aimeriez voir ou ce qui fonctionne bien…" disabled={busy} required aria-describedby="pactora-feedback-count" />
            <small id="pactora-feedback-count" aria-live="polite">{message.length.toLocaleString("fr-FR")} / 3 000 caractères · {remaining.toLocaleString("fr-FR")} restants · 10 minimum</small>
          </label>
          {error && <p className="feedback-error" role="alert">{error}</p>}
          {success && <p className="feedback-success" role="status">Merci. Votre retour a bien été enregistré. Vous le retrouverez dans votre historique ci-dessous.</p>}
          <div className="feedback-submit-row">
            <p>Ne partagez aucune donnée confidentielle ni aucun mot de passe.</p>
            <button type="submit" disabled={busy || message.trim().length < 10}>{busy ? "Envoi en cours…" : "Envoyer mon retour"} <span aria-hidden="true">↗</span></button>
          </div>
        </form>
      </section>
      <section className="feedback-history" aria-labelledby="feedback-history-title">
        <div className="feedback-history-heading">
          <div><p className="eyebrow">SUIVI PERSONNEL</p><h2 id="feedback-history-title">Mes retours</h2></div>
          <span>{history.length} / 10 récents</span>
        </div>
        {history.length === 0 ? (
          <div className="feedback-history-empty"><span aria-hidden="true">◷</span><strong>Aucun retour envoyé pour le moment.</strong><p>Vos prochains messages apparaîtront ici avec leur date et leur état de traitement.</p></div>
        ) : (
          <ol className="feedback-history-list">
            {history.map((entry) => (
              <li key={entry.id}>
                <div className="feedback-history-meta">
                  <span className="feedback-category">{categoryLabels[entry.category]}</span>
                  <span className={`feedback-status is-${entry.status}`}>{statusLabels[entry.status]}</span>
                  <time dateTime={entry.created_at}>{formatFeedbackDate(entry.created_at)}</time>
                </div>
                <p>{entry.message}</p>
                <small>Note : {entry.rating}/5{entry.page_path ? ` · Page : ${entry.page_path}` : ""}</small>
              </li>
            ))}
          </ol>
        )}
        <p className="feedback-history-note">Cet historique est privé à votre compte. Il ne donne pas accès aux retours des autres membres.</p>
      </section>
    </div>
  );
}
