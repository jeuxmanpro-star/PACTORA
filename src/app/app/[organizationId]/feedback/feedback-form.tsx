"use client";
import { useState } from "react";
const categories = [
  { value: "bug", label: "Signaler un problème" }, { value: "idea", label: "Proposer une idée" },
  { value: "usability", label: "Améliorer l’expérience" }, { value: "other", label: "Autre retour" },
];
export function FeedbackForm({ organizationId }: { organizationId: string }) {
  const [category, setCategory] = useState("usability"), [rating, setRating] = useState(4);
  const [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [success, setSuccess] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || message.trim().length < 10) return;
    setBusy(true); setError(""); setSuccess(false);
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/feedback", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, rating, message, pagePath: window.location.pathname }), cache: "no-store",
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Enregistrement impossible.");
      setMessage(""); setSuccess(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Votre retour n’a pas pu être envoyé."); }
    finally { setBusy(false); }
  }
  return <section className="feedback-card">
    <div className="feedback-card-heading"><span className="feedback-symbol" aria-hidden="true">✳</span><div><h2>Partager un retour</h2><p>Votre retour est rattaché à cet espace et reste privé aux personnes autorisées.</p></div></div>
    <form onSubmit={submit}>
      <label className="feedback-field">Type de retour<select value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy}>
        {categories.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
      </select></label>
      <fieldset className="feedback-rating"><legend>Comment évaluez-vous votre expérience ?</legend><div role="group" aria-label="Note de 1 à 5">
        {[1,2,3,4,5].map((value) => <button type="button" key={value} aria-pressed={rating === value} onClick={() => setRating(value)} disabled={busy} className={rating >= value ? "is-active" : ""}>{value}<span className="sr-only"> sur 5</span></button>)}
      </div><small>{["","Très difficile","Difficile","Correcte","Bonne","Excellente"][rating]}</small></fieldset>
      <label className="feedback-field">Votre message<textarea value={message} onChange={(event) => setMessage(event.target.value)} minLength={10} maxLength={3000} rows={6}
        placeholder="Décrivez le problème rencontré, l’idée que vous aimeriez voir ou ce qui fonctionne bien…" disabled={busy} required />
        <small>{message.length}/3 000 caractères · 10 minimum</small></label>
      {error && <p className="feedback-error" role="alert">{error}</p>}
      {success && <p className="feedback-success" role="status">Merci. Votre retour a bien été enregistré pour l’équipe PACTORA.</p>}
      <div className="feedback-submit-row"><p>Ne partagez aucune donnée confidentielle ni aucun mot de passe.</p>
        <button type="submit" disabled={busy || message.trim().length < 10}>{busy ? "Envoi…" : "Envoyer mon retour"} <span aria-hidden="true">↗</span></button></div>
    </form>
  </section>;
}
