"use client";

import { useActionState, useMemo, useState } from "react";
import { createExternalSignatureRequestAction, type CreateSignatureRequestState } from "./actions";

type DocumentOption = { id: string; title: string };
type VersionOption = { id: string; document_id: string; version_number: number };

const initialState: CreateSignatureRequestState = {};

export function CreateSignatureRequestForm({
  organizationId,
  documents,
  versions,
}: {
  organizationId: string;
  documents: DocumentOption[];
  versions: VersionOption[];
}) {
  const [state, action, pending] = useActionState(createExternalSignatureRequestAction, initialState);
  const [documentId, setDocumentId] = useState("");
  const availableVersions = useMemo(
    () => versions.filter((version) => version.document_id === documentId),
    [documentId, versions],
  );

  return (
    <form action={action} className="workspace-create">
      <input type="hidden" name="organizationId" value={organizationId} />
      <label>Document
        <select name="documentId" required value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
          <option value="" disabled>Choisir un document actif</option>
          {documents.map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
        </select>
      </label>
      <label>Version du document
        <select name="documentVersionId" required defaultValue="" disabled={!availableVersions.length}>
          <option value="" disabled>Choisir une version</option>
          {availableVersions.map((version) => <option key={version.id} value={version.id}>Version {version.version_number}</option>)}
        </select>
      </label>
      <label>Nom du signataire
        <input name="signerName" required minLength={2} maxLength={120} autoComplete="name" />
      </label>
      <label>Adresse e-mail du signataire
        <input name="signerEmail" type="email" required maxLength={254} autoComplete="email" />
      </label>
      <label>Validité du lien
        <select name="expirationDays" defaultValue="7">
          <option value="1">1 jour</option><option value="3">3 jours</option>
          <option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option>
        </select>
      </label>
      <button type="submit" className="primary-button" disabled={pending || !documents.length || !availableVersions.length}>
        {pending ? "Création en cours…" : "Créer la demande et générer le lien"}
      </button>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="team-governance-note" role="status">{state.success}</p>}
      {state.invitationUrl && <div className="workspace-section">
        <label htmlFor="pactora-sign-invitation">Lien privé à transmettre</label>
        <input id="pactora-sign-invitation" readOnly value={state.invitationUrl} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" className="quiet-button" onClick={() => navigator.clipboard.writeText(state.invitationUrl!)}>Copier le lien</button>
        <p className="team-governance-note">Le lien contient un secret d&apos;accès. Ne le transmettez qu&apos;après avoir configuré les champs de signature, et uniquement au destinataire prévu. L&apos;envoi automatique par e-mail n&apos;est pas encore activé.</p>
      </div>}
    </form>
  );
}
