"use client";
import { useActionState } from "react";
import { restorePersonalDocumentFromTrashAction, deletePersonalDocumentPermanentlyAction, type PersonalDocumentDeletionState } from "../actions";
const initialState: PersonalDocumentDeletionState = {};
export function PersonalTrashActions({ documentId, purgeAfter }: { documentId: string; purgeAfter: string }) {
  const [restoreState, restoreAction, restoring] = useActionState(restorePersonalDocumentFromTrashAction, initialState);
  const [purgeState, purgeAction, purging] = useActionState(deletePersonalDocumentPermanentlyAction, initialState);
  const expired = Date.now() >= new Date(purgeAfter).getTime();
  return <div className="personal-trash-actions">
    {!expired ? <form action={restoreAction}><input type="hidden" name="documentId" value={documentId} />
      <button className="quiet-button" type="submit" disabled={restoring}>{restoring ? "Restauration…" : "Restaurer"}</button></form> :
      <form action={purgeAction} onSubmit={(event) => {
        if (!window.confirm("Le délai de récupération est terminé. Supprimer définitivement toutes les versions ?")) event.preventDefault();
      }}>
        <input type="hidden" name="documentId" value={documentId} />
        <button className="personal-delete-button" type="submit" disabled={purging}>{purging ? "Suppression…" : "Supprimer définitivement"}</button>
      </form>}
    {restoreState.error ? <p className="auth-error" role="alert">{restoreState.error}</p> : null}
    {restoreState.success ? <p role="status">{restoreState.success}</p> : null}
    {purgeState.error ? <p className="auth-error" role="alert">{purgeState.error}</p> : null}
    {purgeState.success ? <p role="status">{purgeState.success}</p> : null}
  </div>;
}
