"use client";

import { useActionState, useMemo, useState } from "react";
import { createExternalSignatureRequestAction, type CreateSignatureRequestState } from "./actions";

type DocumentOption = { id: string; title: string };
type VersionOption = { id: string; document_id: string; version_number: number };
type SignerDraft = { id: string; name: string; email: string };

const initialState: CreateSignatureRequestState = {};
const createSigner = (): SignerDraft => ({ id: crypto.randomUUID(), name: "", email: "" });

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
  const [signers, setSigners] = useState<SignerDraft[]>([{ id: "signer-1", name: "", email: "" }]);
  const availableVersions = useMemo(
    () => versions.filter((version) => version.document_id === documentId),
    [documentId, versions],
  );
  const signerPayload = JSON.stringify(signers.map(({ name, email }) => ({ name, email })));

  function updateSigner(id: string, field: "name" | "email", value: string) {
    setSigners((current) => current.map((signer) => signer.id === id ? { ...signer, [field]: value } : signer));
  }

  return (
    <form action={action} className="workspace-create">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="signers" value={signerPayload} />

      <label>Document à faire signer
        <select name="documentId" required value={documentId} onChange={(event) => setDocumentId(event.target.value)}>
          <option value="" disabled>Choisir un document actif</option>
          {documents.map((document) => <option key={document.id} value={document.id}>{document.title}</option>)}
        </select>
      </label>
      <label>Version immuable du document
        <select name="documentVersionId" required defaultValue="" disabled={!availableVersions.length}>
          <option value="" disabled>Choisir une version</option>
          {availableVersions.map((version) => <option key={version.id} value={version.id}>Version {version.version_number}</option>)}
        </select>
      </label>

      <section className="workspace-section" aria-labelledby="pactora-signers-title">
        <div className="workspace-section-heading">
          <div>
            <p className="eyebrow">CIRCUIT DE SIGNATURE</p>
            <h3 id="pactora-signers-title">Signataires et ordre de passage</h3>
          </div>
          <span>{signers.length}/10</span>
        </div>
        <p className="team-governance-note">
          Les personnes signeront dans l&apos;ordre affiché. Le lien du signataire suivant ne pourra être utilisé qu&apos;après la signature des précédents.
        </p>
        {signers.map((signer, index) => (
          <div className="workspace-create" key={signer.id}>
            <div className="workspace-section-heading">
              <strong>Étape {index + 1}</strong>
              {signers.length > 1 ? (
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() => setSigners((current) => current.filter((item) => item.id !== signer.id))}
                  disabled={pending}
                >
                  Retirer
                </button>
              ) : null}
            </div>
            <label>Nom complet
              <input
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={signer.name}
                onChange={(event) => updateSigner(signer.id, "name", event.target.value)}
              />
            </label>
            <label>Adresse e-mail
              <input
                required
                type="email"
                maxLength={254}
                autoComplete="email"
                value={signer.email}
                onChange={(event) => updateSigner(signer.id, "email", event.target.value)}
              />
            </label>
          </div>
        ))}
        <button
          type="button"
          className="quiet-button"
          disabled={pending || signers.length >= 10}
          onClick={() => setSigners((current) => [...current, createSigner()])}
        >
          + Ajouter un signataire
        </button>
      </section>

      <label>Validité de la demande et des liens
        <select name="expirationDays" defaultValue="7">
          <option value="1">1 jour</option>
          <option value="3">3 jours</option>
          <option value="7">7 jours</option>
        </select>
      </label>

      <button type="submit" className="primary-button" disabled={pending || !documents.length || !availableVersions.length || !signers.length}>
        {pending ? "Création de la demande…" : `Créer le circuit et préparer ${signers.length} invitation(s)`}
      </button>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="team-governance-note" role="status">{state.success}</p> : null}
      {state.requestId ? (
        <section className="workspace-section" aria-label="Préparation de la demande">
          <p className="team-governance-note">
            Avant l&apos;envoi, configurez un champ de signature obligatoire pour chaque signataire. Le serveur bloque la consultation et la signature tant que tous les emplacements ne sont pas prêts.
          </p>
          <a
            className="quiet-button"
            href={`/app/${organizationId}/files/${documentId}/signatures/${state.requestId}/placements`}
          >
            Configurer les champs du PDF
          </a>
        </section>
      ) : null}
      {state.invitations?.length ? (
        <section className="workspace-section" aria-label="Liens d'invitation privés">
          <h3>Liens privés à transmettre individuellement</h3>
          {state.invitations.map((invitation) => (
            <div className="workspace-create" key={invitation.signingOrder}>
              <strong>Étape {invitation.signingOrder} · {invitation.signerName}</strong>
              <p>{invitation.signerEmail}</p>
              <input
                aria-label={`Lien privé de ${invitation.signerName}`}
                readOnly
                value={invitation.invitationUrl}
                onFocus={(event) => event.currentTarget.select()}
              />
              <button
                type="button"
                className="quiet-button"
                onClick={() => void navigator.clipboard.writeText(invitation.invitationUrl)}
              >
                Copier le lien
              </button>
            </div>
          ))}
          <p className="team-governance-note">
            Chaque lien est un secret individuel, affiché uniquement lorsque l&apos;envoi automatique n&apos;est pas configuré. Transmettez-le seulement au destinataire correspondant.
          </p>
        </section>
      ) : null}
    </form>
  );
}
