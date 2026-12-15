"use client";

import { useActionState } from "react";
import { finalizeSignaturePdfAction, type FinalizeSignaturePdfState } from "./signature-finalization-actions";

const initialState: FinalizeSignaturePdfState = {};

export function SignatureFinalizationForm({
  organizationId,
  documentId,
  requestId,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
}) {
  const [state, formAction, pending] = useActionState(finalizeSignaturePdfAction, initialState);

  return (
    <form action={formAction} className="signature-finalization-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="requestId" value={requestId} />
      <button className="primary-button" type="submit" disabled={pending}>
        {pending ? "Génération du PDF…" : "Générer le PDF signé"}
      </button>
      {state.error ? <p className="form-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="form-success" role="status">{state.success}</p> : null}
    </form>
  );
}
