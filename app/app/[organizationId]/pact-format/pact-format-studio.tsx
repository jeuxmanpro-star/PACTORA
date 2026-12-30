"use client";

import Link from "next/link";
import { useState } from "react";
import "./pact-format.css";

type PactDocumentOption = { id: string; title: string; kind: string };

export function PactFormatStudio({ organizationId, pactDocuments }: { organizationId: string; pactDocuments: PactDocumentOption[] }) {
  const [title, setTitle] = useState("Mon premier document PACTORA");
  const [kind, setKind] = useState("custom");
  const [documentId, setDocumentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function download() {
    if ((!documentId && !title.trim()) || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/documents/pact/export`, {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify(documentId ? { documentId } : { title, kind }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? "Export .PACT impossible.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") ?? "";
      const serverName = disposition.match(/filename="([^"]+)"/)?.[1];
      const fallback = (title.trim().replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-|-$/g, "") || "document") + ".pact";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = serverName || fallback; anchor.click();
      URL.revokeObjectURL(url);
      setMessage(documentId
        ? "Le paquet natif complet a été exporté depuis le coffre : pages, éléments et ressources embarquées sont conservés."
        : "Paquet .PACT vierge créé. Ouvrez-le dans le Studio pour composer votre document, puis exportez sa version native depuis le coffre.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Export impossible.");
    } finally { setBusy(false); }
  }

  return <div className="pact-format-studio">
    <section className="pact-format-hero">
      <div><span className="pact-format-mark">.PACT</span><p className="eyebrow">FORMAT NATIF PACTORA · VERSION 1</p>
        <h2>Un format documentaire qui nous appartient.</h2>
        <p>Un conteneur ZIP versionné avec manifeste structuré, pages, éléments et ressources contrôlées par empreintes SHA-256.</p>
      </div>
      <div className="pact-format-orbit"><strong>PACT</strong><span>Portable · Archivable · Composable · Transférable</span></div>
    </section>

    <div className="pact-format-grid">
      <section className="pact-format-card">
        <p className="eyebrow">EXPORTER UN DOCUMENT EXISTANT</p><h3>Récupérer un fichier .PACT complet</h3>
        <p>Choisissez un document natif déjà enregistré. PACTORA récupère sa dernière version vérifiée, sans reconstruire ni aplatir son contenu.</p>
        <label>Document du coffre
          <select value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
            <option value="">Choisir un document natif…</option>
            {pactDocuments.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
        <button disabled={!documentId || busy} onClick={download}>{busy ? "Préparation du paquet…" : "Exporter le document complet ↗"}</button>
        {!pactDocuments.length ? <p className="pact-format-note">Aucun document natif enregistré pour le moment. Créez-en un dans le Studio documentaire ou importez un paquet.</p> : null}
      </section>

      <section className="pact-format-card">
        <p className="eyebrow">CRÉER UN PAQUET NATIF</p><h3>Créer un nouveau fichier .pact</h3>
        <label>Titre du document<input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={240} /></label>
        <label>Type<select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="custom">Document général</option><option value="invoice">Facture</option><option value="quote">Devis</option>
          <option value="receipt">Reçu</option><option value="purchase_order">Bon de commande</option><option value="letter">Lettre</option>
          <option value="certificate">Certificat</option><option value="report">Rapport</option><option value="template">Modèle</option>
        </select></label>
        <button disabled={!title.trim() || busy} onClick={download}>{busy ? "Préparation du paquet…" : "Créer un paquet .PACT ↗"}</button>
      </section>

      <section className="pact-format-card">
        <p className="eyebrow">IMPORTER / PRÉVISUALISER</p><h3>Ouvrir un fichier .pact</h3>
        <p>Le lecteur contrôle la structure ZIP, le manifeste, les chemins, les types MIME, les dimensions et les empreintes SHA-256 des ressources.</p>
        <Link className="pact-format-link" href={`/app/${organizationId}/documents/pact/import`}>Importer et vérifier un .PACT ↗</Link>
        <p className="pact-format-note">Les fichiers importés peuvent être conservés dans le coffre privé puis ouverts dans le Studio natif.</p>
      </section>
    </div>

    {message && <p className="pact-format-success" role="status">{message}</p>}
    {error && <p className="pact-format-error" role="alert">{error}</p>}

    <section className="pact-format-spec">
      <p className="eyebrow">SPÉCIFICATION TECHNIQUE</p><h3>Un format structuré, pas un simple fichier renommé</h3>
      <div className="pact-format-spec-grid">
        <article><b>01 · Manifeste</b><p>Identifiant de format, version, producteur, métadonnées et document.</p></article>
        <article><b>02 · Pages</b><p>Dimensions en points, orientation, arrière-plan et identifiants stables.</p></article>
        <article><b>03 · Éléments</b><p>Texte, formes, tableaux, tampons et images positionnés sur les pages.</p></article>
        <article><b>04 · Ressources</b><p>Images PNG/JPEG/WebP embarquées avec taille et empreinte SHA-256.</p></article>
      </div>
      <p className="pact-format-footnote">Un paquet exporté depuis un document existant conserve son manifeste et ses ressources binaires. Le format reste indépendant du PDF : le PDF est une sortie de diffusion, le .PACT est la source documentaire rééditable.</p>
    </section>
  </div>;
}
