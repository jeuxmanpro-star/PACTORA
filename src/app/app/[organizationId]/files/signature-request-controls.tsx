"use client";

import { useActionState, useState } from "react";
import {
  cancelSignatureRequestAction,
  renewSignatureInvitationAction,
  type SignatureLifecycleState,
} from "./actions";

type SignerControl = {
  id: string;
  signer_type: "internal" | "external";
  display_name: string;
  email: string;
  status: string;
};

const initialState: SignatureLifecycleState = {};

function SignerInvitationControl({
  organizationId,
  documentId,
  requestId,
  signer,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
  signer: SignerControl;
}) {
  const [state, action, pending] = useActionState(renewSignatureInvitationAction, initialState);
  const [copied, setCopied] = useState(false);
  if (signer.signer_type !== "external" || !["pending", "viewed"].includes(signer.status)) return null;

  async function copyInvitation() {
    if (!state.invitationUrl) return;
    try {
      await navigator.clipboard.writeText(state.invitationUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return <div className="signature-lifecycle-control">
    <form action={action}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="requestId" value={requestId} />
      <input type="hidden" name="signerId" value={signer.id} />
      <button className="quiet-button" type="submit" disabled={pending}>
        {pending ? "Renouvellement…" : "Renouveler le lien"}
      </button>
    </form>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    {state.invitationUrl && <div className="signature-link-card">
      <small>{state.invitationUrl}</small>
      <button className="quiet-button" type="button" onClick={copyInvitation}>{copied ? "Copié" : "Copier le nouveau lien"}</button>
      <p className="auth-copy">Ce lien n'est affiché qu'une fois. Copiez-le avant de quitter ou d'actualiser cette page.</p>
    </div>}
  </div>;
}

export function SignatureRequestControls({
  organizationId,
  documentId,
  requestId,
  requestStatus,
  signers,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
  requestStatus: string;
  signers: SignerControl[];
}) {
  const [state, action, pending] = useActionState(cancelSignatureRequestAction, initialState);
  const canCancel = ["pending", "partially_signed"].includes(requestStatus);

  return <div className="signature-lifecycle-controls">
    {canCancel && <form action={action} className="signature-cancel-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="documentId" value={documentId} />
      <input type="hidden" name="requestId" value={requestId} />
      <button className="quiet-button" type="submit" disabled={pending}>
        {pending ? "Annulation…" : "Annuler la demande"}
      </button>
    </form>}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    {canCancel && signers.map((signer) => <SignerInvitationControl
      key={signer.id}
      organizationId={organizationId}
      documentId={documentId}
      requestId={requestId}
      signer={signer}
    />)}
  </div>;
}
