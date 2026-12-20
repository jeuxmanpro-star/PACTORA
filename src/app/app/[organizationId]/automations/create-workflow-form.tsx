"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function CreateWorkflowForm({ organizationId }: { organizationId: string }) {
  const [name, setName] = useState("Nouveau scénario");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function create() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/workflows`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Création impossible.");
      router.push(`/app/${organizationId}/automations/${data.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Création impossible.");
      setBusy(false);
    }
  }

  return <div className="workspace-create workflow-create-form">
    <label htmlFor="workflow-name">Nom du scénario</label>
    <input id="workflow-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
    <button className="primary-button" type="button" disabled={busy || !name.trim()} onClick={create}>{busy ? "Création…" : "Créer un scénario"}</button>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}
  </div>;
}
