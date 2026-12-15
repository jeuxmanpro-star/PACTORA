"use client";

import { useActionState } from "react";
import { cancelSignatureRequestAction, type CancelSignatureRequestState } from "./request-actions";

const initialState: CancelSignatureRequestState = {};

export function CancelSignatureRequestForm({
  organizationId,
  requestId,
}: {
  organizationId: string;
  requestId: string;
}) {
  const [state, action, pending] = useActionState(
    async (_previous: CancelSignatureRequestState, formData: FormData) =>
      cancelSignatureRequestAction(formData),
    initialState,
  );

  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm("Annuler cette demande ? Les invitations en attente deviendront inutilisables.")) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="requestId" value={requestId} />
      <button className="quiet-button" type="submit" disabled={pending}>
        {pending ? "Annulation…" : "Annuler la demande"}
      </button>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="team-governance-note" role="status">{state.success}</p>}
    </form>
  );
}
