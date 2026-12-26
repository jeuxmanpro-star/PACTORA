"use client";

import { useActionState, useState } from "react";
import {
  delegatePublicSignatureAction,
  submitPublicSignatureAction,
  type PublicSignatureDelegationState,
  type PublicSignatureState,
} from "./actions";

const initialSignatureState: PublicSignatureState = {};
const initialDelegationState: PublicSignatureDelegationState = {};

export function PublicSignatureForm({
  token,
  signerName,
  canSign,
  canDelegate,
}: {
  token: string;
  signerName: string;
  canSign: boolean;
  canDelegate: boolean;
}) {
  const [state, action, pending] = useActionState(submitPublicSignatureAction, initialSignatureState);
  const [delegation, delegateAction, delegating] = useActionState(delegatePublicSignatureAction, initialDelegationState);
  const [linkCopied, setLinkCopied] = useState(false);

  async function copyDelegationLink() {
    if (!delegation.delegateLink || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${delegation.delegateLink}`);
      setLinkCopied(true);
    } catch {
      setLinkCopied(false);
    }
  }

  if (state.success) {
    return <div className="workspace-success" role="status"><h2>Signature enregistrée</h2><p>{state.success}</p></div>;
  }

  if (delegation.success && delegation.delegateLink) {
    return (
      <section className="workspace-success" role="status">
        <h2>Délégation RELAY enregistrée</h2>
        <p>{delegation.success}</p>
        <label htmlFor="relay-delegate-link">Lien privé du délégataire</label>
        <input id="relay-delegate-link" readOnly value={delegation.delegateLink} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="primary-button" onClick={copyDelegationLink}>
          {linkCopied ? "Lien copié" : "Copier le lien complet"}
        </button>
        <p className="auth-copy">Le lien initial est désormais invalide. Le délégataire doit recevoir ce nouveau lien ; l’envoi automatique par e-mail n’est pas encore activé.</p>
      </section>
    );
  }

  if (!canSign && !canDelegate) {
    return <div className="workspace-empty"><p>Cette demande n’est pas encore disponible. Si le circuit est séquentiel, attendez la validation des signataires précédents.</p></div>;
  }

  return (
    <div className="workspace-form-stack">
      {canDelegate && (
        <form action={delegateAction} className="workspace-form">
          <input type="hidden" name="token" value={token} />
          <section className="workspace-panel" aria-labelledby="relay-title">
            <h2 id="relay-title">RELAY · Déléguer cette signature</h2>
            <p className="auth-copy">Si vous êtes autorisé à déléguer, vous pouvez transférer cette demande une seule fois à une personne désignée. Votre lien sera immédiatement invalidé et un nouveau lien privé sera créé pour elle.</p>
            <label htmlFor="relay-name">Nom du délégataire</label>
            <input id="relay-name" name="delegateName" maxLength={160} required />
            <label htmlFor="relay-email">E-mail du délégataire</label>
            <input id="relay-email" name="delegateEmail" type="email" autoComplete="email" maxLength={254} required />
            <label htmlFor="relay-reason">Motif de la délégation</label>
            <textarea id="relay-reason" name="reason" rows={3} minLength={10} maxLength={500} required />
            <label className="relay-consent">
              <input type="checkbox" name="delegateConsent" required />
              Je confirme être autorisé à déléguer cette signature et consens explicitement à invalider mon lien actuel.
            </label>
            {delegation.error && <p className="auth-error" role="alert">{delegation.error}</p>}
            <button type="submit" className="primary-button" disabled={delegating}>
              {delegating ? "Enregistrement…" : "Confirmer la délégation"}
            </button>
          </section>
        </form>
      )}

      {canSign ? (
        <form action={action} className="workspace-form">
          <input type="hidden" name="token" value={token} />
          <label htmlFor="signature-name">Nom complet</label>
          <input id="signature-name" name="name" defaultValue={signerName} autoComplete="name" maxLength={160} required />
          <label htmlFor="signature-consent">Consentement explicite</label>
          <textarea id="signature-consent" name="consent" rows={4} minLength={20} maxLength={1000} required placeholder="Écrivez votre consentement après avoir pris connaissance du document." />
          <p className="auth-copy">La validation enregistre votre nom déclaré, votre consentement et l’heure de signature. Cette méthode ne constitue pas une vérification d’identité.</p>
          {state.error && <p className="auth-error" role="alert">{state.error}</p>}
          <button type="submit" className="primary-button" disabled={pending}>{pending ? "Enregistrement…" : "Signer électroniquement"}</button>
        </form>
      ) : (
        <p className="auth-copy">L’aperçu sécurisé du document n’est pas disponible. La signature reste bloquée ; vous pouvez toutefois utiliser RELAY pour désigner un délégataire.</p>
      )}
    </div>
  );
}
