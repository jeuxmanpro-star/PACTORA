"use client";

import { useActionState } from "react";
import { archiveDocumentAction, restoreDocumentAction, type DocumentLifecycleState } from "./lifecycle-actions";

const initialState: DocumentLifecycleState = {};

export function DocumentLifecycleActions({ organizationId, documentId, archived }: {
  organizationId: string;
  documentId: string;
  archived: boolean;
}) {
  const action = archived ? restoreDocumentAction : archiveDocumentAction;
  const [state, formAction, pending] = useActionState(action, initialState);

  return (
    <div className="document-lifecycle-actions">
      <form action={formAction}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="documentId" value={documentId} />
        <button className="quiet-button" type="submit" disabled={pending}>
          {pending ? "Traitement…" : archived ? "Restaurer" : "Archiver"}
        </button>
      </form>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
    </div>
  );
}
