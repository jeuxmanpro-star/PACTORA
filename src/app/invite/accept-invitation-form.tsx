"use client";

import { useActionState } from "react";
import { acceptInvitationAction, type InvitationAcceptState } from "./actions";

export function AcceptInvitationForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(acceptInvitationAction, {} as InvitationAcceptState);
  return (
    <form action={action} className="auth-form invite-accept-form">
      <input type="hidden" name="token" value={token} />
      <p>En acceptant, vous rejoindrez l’organisation avec le rôle défini par son administrateur. Votre adresse e-mail doit correspondre à celle de l’invitation.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      <button type="submit" disabled={pending}>{pending ? "Vérification…" : "Accepter l’invitation"}</button>
    </form>
  );
}
