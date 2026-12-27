"use client";

import { useActionState } from "react";
import {
  verifyPersonalDocumentVersionAction,
  type PersonalIntegrityCheckState,
} from "../actions";

const initialState: PersonalIntegrityCheckState = {};

export function PersonalDocumentIntegrityButton({
  documentId,
  versionId,
  lastResult,
  lastCheckedAt,
}: {
  documentId: string;
  versionId: string;
  lastResult?: string | null;
  lastCheckedAt?: string | null;
}) {
  const [state, formAction, pending] = useActionState(
    verifyPersonalDocumentVersionAction,
    initialState,
  );

  return (
    <div className="personal-integrity-check">
      <form action={formAction}>
        <input type="hidden" name="documentId" value={documentId} />
        <input type="hidden" name="versionId" value={versionId} />
        <button className="quiet-button" type="submit" disabled={pending}>
          {pending ? "Vérification…" : "Vérifier l’intégrité"}
        </button>
      </form>
      {lastResult && lastCheckedAt ? (
        <p className="personal-integrity-last">
          Dernier contrôle : {lastResult.replaceAll("_", " ")} · {new Date(lastCheckedAt).toLocaleString("fr-FR")}
        </p>
      ) : null}
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="personal-integrity-success" role="status">{state.success}</p> : null}
      {state.warning ? <p className="auth-error" role="alert">{state.warning}</p> : null}
    </div>
  );
}
