"use client";

import { useActionState } from "react";
import { createAndSendSignatureEnvelopeAction, type CreateEnvelopeState } from "./actions";

const initial: CreateEnvelopeState = {};

export function CreateSignatureEnvelopeForm({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(createAndSendSignatureEnvelopeAction, initial);
  return (
    <form action={action} className="workspace-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <label htmlFor="sign-document">Identifiant du document</label>
      <input id="sign-document" name="documentId" required placeholder="UUID du document" />
      <label htmlFor="sign-version">Identifiant de la version exacte</label>
      <input id="sign-version" name="versionId" required placeholder="UUID de la version PDF" />
      <label htmlFor="sign-title">Objet de la signature</label>
      <input id="sign-title" name="title" required maxLength={200} />
      <label htmlFor="sign-message">Message (facultatif)</label>
      <textarea id="sign-message" name="message" rows={2} maxLength={2000} />
      <label htmlFor="sign-order">Ordre de signature</label>
      <select id="sign-order" name="order" defaultValue="parallel"><option value="parallel">En parallèle</option><option value="sequential">Séquentiel</option></select>
      <label htmlFor="sign-expiry">Échéance</label>
      <input id="sign-expiry" name="expiresAt" type="datetime-local" required />
      <label htmlFor="sign-participants">Signataires (JSON)</label>
      <textarea id="sign-participants" name="participants" rows={5} required defaultValue={'[{"email":"client@example.com","name":"Nom du signataire","order":1}]'} />
      <p className="auth-copy">Après création, les liens privés sont affichés une seule fois. Transmettez chaque lien uniquement au destinataire prévu.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <div className="workspace-success" role="status"><p>{state.success}</p>{state.invitationLinks?.map((link) => <p key={link}><code>{link}</code></p>)}</div>}
      <button className="primary-button" type="submit" disabled={pending}>{pending ? "Création…" : "Créer et envoyer le circuit"}</button>
    </form>
  );
}
