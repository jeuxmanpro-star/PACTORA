"use client";
import { useActionState } from "react";
import { movePersonalDocumentToTrashAction, type PersonalDocumentDeletionState } from "../actions";
const initialState: PersonalDocumentDeletionState = {};
export function PersonalDocumentTrashButton({ documentId }: { documentId: string }) {
  const [state, formAction, pending] = useActionState(movePersonalDocumentToTrashAction, initialState);
  return <div className="personal-document-delete">
    <p>Le document sera déplacé dans la corbeille pendant 30 jours. Ses fichiers et versions seront conservés, mais tous les liens externes seront révoqués immédiatement. Vous pourrez le restaurer pendant ce délai.</p>
    <form action={formAction} onSubmit={(event) => {
      if (!window.confirm("Déplacer ce document dans la corbeille ? Vous aurez 30 jours pour le restaurer.")) event.preventDefault();
    }}>
      <input type="hidden" name="documentId" value={documentId} />
      <button className="personal-delete-button" type="submit" disabled={pending}>{pending ? "Déplacement…" : "Déplacer dans la corbeille"}</button>
    </form>
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.success ? <p role="status">{state.success}</p> : null}
  </div>;
}
