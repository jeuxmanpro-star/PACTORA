"use client";

import { useState, type ChangeEvent } from "react";

export function PdfIntegrityCheck({ expectedDigest }: { expectedDigest: string }) {
  const [state, setState] = useState<{ label: string; digest?: string; valid?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function inspect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    setState(null);
    if (!file) return;
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setState({ label: "Sélectionnez un fichier PDF." });
      return;
    }
    if (file.size < 1 || file.size > 52_428_800) {
      setState({ label: "Le fichier doit peser au maximum 50 Mio." });
      return;
    }
    setBusy(true);
    try {
      const bytes = await file.arrayBuffer();
      const digestBytes = await crypto.subtle.digest("SHA-256", bytes);
      const digest = Array.from(new Uint8Array(digestBytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const valid = digest === expectedDigest;
      setState({ label: valid ? "Empreinte identique : ce fichier correspond exactement au PDF final enregistré." : "Empreinte différente : ce fichier n’est pas identique au PDF final enregistré.", digest, valid });
    } catch {
      setState({ label: "Le navigateur n’a pas pu calculer l’empreinte du fichier." });
    } finally {
      setBusy(false);
      event.currentTarget.value = "";
    }
  }

  return (
    <section className="workspace-section">
      <h2>Comparer un fichier PDF</h2>
      <p>Le calcul SHA-256 est effectué localement dans votre navigateur. Le fichier sélectionné n’est pas téléversé.</p>
      <label className="field-label" htmlFor="verification-pdf">Choisir le PDF à contrôler</label>
      <input id="verification-pdf" type="file" accept="application/pdf,.pdf" onChange={inspect} disabled={busy} />
      {busy ? <p role="status">Calcul de l’empreinte…</p> : null}
      {state ? (
        <div className="workspace-empty" role="status">
          <strong>{state.label}</strong>
          {state.digest ? <p className="verification-digest">SHA-256 calculé : {state.digest}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
