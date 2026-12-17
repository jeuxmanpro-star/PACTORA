"use client";

import { useState } from "react";
import styles from "./share-controls.module.css";

type ShareLink = {
  id: string;
  expires_at: string;
  revoked_at: string | null;
  access_count: number;
};

export function ReceiptShareControls({
  organizationId,
  receiptId,
  initialLinks,
}: {
  organizationId: string;
  receiptId: string;
  initialLinks: ShareLink[];
}) {
  const [links, setLinks] = useState(initialLinks);
  const [expiryDays, setExpiryDays] = useState(7);
  const [createdUrl, setCreatedUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function createLink() {
    setBusy(true); setError(""); setCreatedUrl("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/receipts/${receiptId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiryDays }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Création du lien impossible.");
      setCreatedUrl(result.url);
      setLinks((current) => [{ id: result.id, expires_at: result.expiresAt, revoked_at: null, access_count: 0 }, ...current]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création du lien impossible.");
    } finally { setBusy(false); }
  }

  async function revokeLink(linkId: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/receipts/${receiptId}/share/${linkId}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Révocation impossible.");
      if (result.revoked) setLinks((current) => current.map((link) =>
        link.id === linkId ? { ...link, revoked_at: new Date().toISOString() } : link
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Révocation impossible.");
    } finally { setBusy(false); }
  }

  return <section className={styles.panel} aria-labelledby="receipt-share-title">
    <div className={styles.heading}>
      <div><h2 id="receipt-share-title">Partager au client</h2><p>Créez un accès temporaire au reçu, révocable à tout moment.</p></div>
      <label>Validité
        <select value={expiryDays} onChange={(event) => setExpiryDays(Number(event.target.value))} disabled={busy}>
          <option value={1}>24 heures</option><option value={3}>3 jours</option><option value={7}>7 jours</option>
          <option value={14}>14 jours</option><option value={30}>30 jours</option>
        </select>
      </label>
    </div>
    <button type="button" onClick={createLink} disabled={busy}>{busy ? "Traitement…" : "Créer un lien sécurisé"}</button>
    {error && <p role="alert">{error}</p>}
    {createdUrl && <div className={styles.created}>
      <label htmlFor="receipt-share-url">Lien client (affiché une seule fois)</label>
      <input id="receipt-share-url" readOnly value={createdUrl} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" onClick={() => void navigator.clipboard.writeText(createdUrl)}>Copier le lien</button>
    </div>}
    {links.length > 0 && <div className={styles.history}>
      <h3>Liens émis</h3>
      {links.map((link) => <div className={styles.row} key={link.id}>
        <span>{link.revoked_at ? "Révoqué" : new Date(link.expires_at) <= new Date() ? "Expiré" : "Actif"}
          <small>Expire le {new Date(link.expires_at).toLocaleString("fr-FR")} · {link.access_count} accès</small>
        </span>
        {!link.revoked_at && new Date(link.expires_at) > new Date() &&
          <button type="button" disabled={busy} onClick={() => void revokeLink(link.id)}>Révoquer</button>}
      </div>)}
    </div>}
  </section>;
}
