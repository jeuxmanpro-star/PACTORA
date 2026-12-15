"use client";

import { useActionState } from "react";
import { respondToSignatureInvitationAction, type InvitationResponseState } from "./actions";

const initialState: InvitationResponseState = {};

export function InvitationResponseForm({ token, signerName }: { token: string; signerName: string }) {
  const [state, action, pending] = useActionState(respondToSignatureInvitationAction, initialState);
  return (
    <form action={action} className="workspace-create">
      <input type="hidden" name="token" value={token} />
      <label>Confirmez votre nom
        <input name="typedName" required minLength={2} maxLength={120} defaultValue={signerName} autoComplete="name" />
      </label>
      <label className="team-governance-note">
        <input type="checkbox" name="consent" value="accepted" />
        Je confirme avoir consulté le document présenté, comprendre que mon action constitue une signature électronique par saisie de mon nom, et consentir à signer cette version précise du document.
      </label>
      <div className="workspace-actions">
        <button type="submit" name="action" value="sign" className="primary-button" disabled={pending}>Signer le document</button>
        <button type="submit" name="action" value="decline" className="quiet-button" disabled={pending}>Refuser de signer</button>
      </div>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="team-governance-note" role="status">{state.success}</p>}
      <p className="team-governance-note">La saisie du nom constitue une signature électronique simple dans Pactora. Elle ne représente pas, à elle seule, une signature électronique qualifiée ou une certification d&apos;identité.</p>
    </form>
  );
}
