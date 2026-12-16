"use client";

import { useState } from "react";

type Result = { status: "verified" | "mismatch" | "unverifiable"; message: string; checkedAt?: string };

export function VerifyDocumentIntegrity({ organizationId, documentId, versionId }: {
  organizationId: string; documentId: string; versionId: string;
}) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function verify() {
    setPending(true); setError(""); setResult(null);
    try {
      const response = await fetch(`/app/${organizationId}/files/${documentId}/versions/${versionId}/verify`, { method: "POST" });
      const payload = await response.json();
      if (!response.ok && response.status !== 409) throw new Error(payload.error ?? "Vérification impossible.");
      if (payload.status) setResult(payload as Result);
      else throw new Error(payload.error ?? "Vérification impossible.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Une erreur inattendue est survenue.");
    } finally { setPending(false); }
  }

  return <div className="document-integrity-check">
    <button className="quiet-button" type="button" onClick={verify} disabled={pending}>
      {pending ? "Vérification des octets…" : "Vérifier l’intégrité"}
    </button>
    {result && <p role="status" className={result.status === "verified" ? "auth-success" : "auth-error"}>
      {result.message}{result.checkedAt ? ` · ${new Date(result.checkedAt).toLocaleString("fr-FR")}` : ""}
    </p>}
    {error && <p role="alert" className="auth-error">{error}</p>}
  </div>;
}
