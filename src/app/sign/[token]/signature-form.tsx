"use client";

import { useActionState } from "react";
import { respondToPublicSignatureAction, type PublicSignatureState } from "./actions";

const initialState: PublicSignatureState = {};

export function PublicSignatureForm({ token, signerName }: { token: string; signerName: string }) {
  const [state, action, pending] = useActionState(respondToPublicSignatureAction, initialState);
  if (state.outcome) return <div className="public-sign-complete" role="status"><h3>{state.outcome === "signed" ? "Signature enregistrée" : "Refus enregistré"}</h3><p>{state.success}</p><p>Vous pouvez fermer cette page.</p></div>;

  return <form action={action} className="sales-form public-sign-form">
    <input type="hidden" name="token" value={token} />
    <label>Nom complet<input name="typedName" defaultValue={signerName} autoComplete="name" required minLength={2} maxLength={120} /></label>
    <fieldset className="public-sign-choice"><legend>Votre décision</legend>
      <label><input type="radio" name="intent" value="sign" defaultChecked /> Je souhaite signer le document</label>
      <label><input type="radio" name="intent" value="decline" /> Je refuse de signer le document</label>
    </fieldset>
    <label className="public-sign-consent"><input type="checkbox" name="consent" /> Je confirme avoir lu le document et, si je choisis de signer, je consens à utiliser cette signature électronique par saisie de mon nom. Je reconnais que ma décision sera horodatée et associée à l&apos;empreinte du document.</label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Confirmer ma décision"}</button>
    <p className="auth-copy">Votre décision ne pourra pas être annulée depuis ce lien après son enregistrement.</p>
  </form>;
}
