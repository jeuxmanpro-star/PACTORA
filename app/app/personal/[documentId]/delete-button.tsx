"use client";

import { useActionState } from "react";
import {
  deletePersonalDocumentPermanentlyAction,
  type PersonalDocumentDeletionState,
} from "../actions";

const initialState: PersonalDocumentDeletionState = {};

export function PersonalDocumentDeleteButton({ documentId }: { documentId: string }) {
  const [state, formAction, pending] = useActionState(
    deletePersonalDocumentPermanentlyAction,
    initialState,
  );

  return (
    <div className="personal-document-delete">
      <p>La suppression retire les fichiers de toutes les versions et révoque immédiatement tous les liens externes. Les empreintes et événements de preuve restent conservés dans un registre minimal.</p>
      <form
        action={formAction}
        onSubmit={(event) => {
          if (!window.confirm("Confirmer la suppression définitive ? Cette opération ne peut pas être annulée.")) {
            event.preventDefault();
          }
        }}
      >
        <input type="hidden" name="documentId" value={documentId} />
        <button className="personal-delete-button" type="submit" disabled={pending}>
          {pending ? "Suppression en cours…" : "Supprimer définitivement"}
        </button>
      </form>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p role="status">{state.success}</p> : null}
    </div>
  );
}
