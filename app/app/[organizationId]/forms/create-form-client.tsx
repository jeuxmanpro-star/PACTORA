"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CreateFormClient({ organizationId }: { organizationId: string }) {
  const [title, setTitle] = useState("Nouveau formulaire");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function create() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/forms`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description: "", schema: { version: 1, fields: [] } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Création impossible.");
      router.push(`/app/${organizationId}/forms/${data.form.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création impossible.");
      setBusy(false);
    }
  }

  return <div className="workspace-create flex flex-wrap items-end gap-3">
    <label className="min-w-[240px] flex-1 text-sm">Nom du formulaire<input className="mt-1 w-full" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} /></label>
    <button className="button-primary" type="button" disabled={busy || !title.trim()} onClick={create}>{busy ? "Création…" : "Créer le formulaire"}</button>
    {error ? <p className="auth-error w-full" role="alert">{error}</p> : null}
  </div>;
}
