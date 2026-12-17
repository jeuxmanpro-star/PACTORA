"use client";

import { useActionState } from "react";
import { submitPublicSignatureAction, type PublicSignatureState } from "./actions";

const initialState: PublicSignatureState = {};

export function PublicSignatureForm({ token, signerName, canSign }: { token: string; signerName: string; canSign: boolean }) {
  const [state, action, pending] = useActionState(submitPublicSignatureAction, initialState);
  if (state.success) return <div className="workspace-success" role="status"><h2>Signature enregistrée</h2><p>{state.success}</p></div>;
  if (!canSign) return <div className="workspace-empty"><p>Cette demande n’est pas encore disponible pour votre signature. Si le circuit est séquentiel, attendez la validation des signataires précédents.</p></div>;
  return (
    <form action={action} className="workspace-form">
      <input type="hidden" name="token" value={token} />
      <label htmlFor="signature-name">Nom complet</label>
      <input id="signature-name" name="name" defaultValue={signerName} autoComplete="name" maxLength={160} required />
      <label htmlFor="signature-consent">Consentement explicite</label>
      <textarea id="signature-consent" name="consent" rows={4} minLength={20} maxLength={1000} required defaultValue="Je confirme avoir pris connaissance du document présenté et consens à signer électroniquement cette demande." />
      <p className="auth-copy">La validation enregistre votre nom déclaré, votre consentement et l’heure de signature. Cette méthode ne constitue pas une vérification d’identité.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      <button type="submit" className="primary-button" disabled={pending}>{pending ? "Enregistrement…" : "Signer électroniquement"}</button>
    </form>
  );
}
