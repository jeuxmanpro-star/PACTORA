"use client";

import { useState } from "react";
import { verifyStampApplicationAction, type StampEvidenceVerificationActionResult } from "../../stamps/actions";

export function StampEvidenceVerifier({
  organizationId,
  documentId,
  applicationId,
}: {
  organizationId: string;
  documentId: string;
  applicationId: string;
}) {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<StampEvidenceVerificationActionResult | null>(null);

  async function verify() {
    setPending(true);
    setResult(null);
    try {
      setResult(await verifyStampApplicationAction(organizationId, documentId, applicationId));
    } catch {
      setResult({ error: "Le contrôle d’intégrité n’a pas pu être exécuté. Réessayez." });
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stamp-evidence-verifier">
      <button className="quiet-button" type="button" onClick={verify} disabled={pending}>
        {pending ? "Vérification en cours…" : "Vérifier l’intégrité des preuves"}
      </button>
      {result?.error && <p role="alert">{result.error}</p>}
      {result?.status && (
        <div role="status" aria-live="polite">
          <strong>{result.status === "verified" ? "Intégrité confirmée" : "Anomalie détectée"}</strong>
          <p>{result.status === "verified"
            ? "Les fichiers source et résultat correspondent aux empreintes enregistrées. Les versions et le relevé des placements sont cohérents."
            : "Au moins un contrôle ne correspond pas aux empreintes ou aux éléments de preuve enregistrés."}</p>
          <ul>
            <li>PDF source : {result.sourceIntegrity ? "conforme" : "non conforme"}</li>
            <li>PDF produit : {result.outputIntegrity ? "conforme" : "non conforme"}</li>
            <li>Liaison des versions : {result.versionLinkIntegrity ? "conforme" : "non conforme"}</li>
            <li>Placements : {result.placementIntegrity ? "conformes" : "non conformes"}</li>
          </ul>
          {result.checkedAt && <small>Contrôle effectué le {new Date(result.checkedAt).toLocaleString("fr-FR")} · contrôle à la demande, non assimilable à une certification institutionnelle.</small>}
        </div>
      )}
    </div>
  );
}
