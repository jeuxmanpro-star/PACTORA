"use client";

import { useActionState } from "react";
import { useState } from "react";
import { respondToPublicSignatureAction, type PublicSignatureState } from "./actions";

const initialState: PublicSignatureState = {};

export function PublicSignatureForm({ token, signerName }: { token: string; signerName: string }) {
  const [state, action, pending] = useActionState(respondToPublicSignatureAction, initialState);
  const [decision, setDecision] = useState<"sign" | "decline">("sign");
  if (state.outcome) return <div className="public-sign-complete" role="status"><h3>{state.outcome === "signed" ? "Signature enregistrée" : "Refus enregistré"}</h3><p>{state.success}</p><p>Vous pouvez fermer cette page.</p></div>;

  return <form action={action} className="sales-form public-sign-form">
    <input type="hidden" name="token" value={token} />
    <input type="hidden" name="intent" value={decision} />
    <label>Nom complet<input name="typedName" defaultValue={signerName} autoComplete="name" required minLength={2} maxLength={120} /></label>
    <label className="public-sign-consent"><input type="checkbox" name="consent" /> Je confirme avoir lu le document et, si je choisis de signer, je consens à utiliser cette signature électronique par saisie de mon nom. Je reconnais que ma décision sera horodatée et associée à l'empreinte du document.</label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    <div className="public-sign-actions">
      <button className="sales-submit" type="submit" disabled={pending} onClick={() => setDecision("sign")}>{pending ? "Enregistrement…" : "Signer électroniquement"}</button>
      <button className="quiet-button public-sign-decline" type="submit" disabled={pending} onClick={() => setDecision("decline")}>Refuser la signature</button>
    </div>
    <p className="auth-copy">Votre décision ne pourra pas être annulée depuis ce lien après son enregistrement.</p>
  </form>;
}
