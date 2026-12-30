"use client";

import { useMemo, useState } from "react";
import { useActionState } from "react";
import { createAndSendSignatureEnvelopeAction, type CreateEnvelopeState } from "./actions";

type SignableVersion = {
  id: string;
  versionNumber: number;
  filename: string;
  byteSize: number;
  checksum: string;
  createdAt: string;
};

type SignableDocument = {
  id: string;
  title: string;
  documentType: string;
  versions: SignableVersion[];
};

type ParticipantDraft = { name: string; email: string };

const initial: CreateEnvelopeState = {};

function formatBytes(value: number) {
  if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + " Ko";
  return (value / (1024 * 1024)).toFixed(1) + " Mo";
}

export function CreateSignatureEnvelopeForm({
  organizationId,
  documents,
}: {
  organizationId: string;
  documents: SignableDocument[];
}) {
  const [state, action, pending] = useActionState(createAndSendSignatureEnvelopeAction, initial);
  const [documentId, setDocumentId] = useState(documents[0]?.id ?? "");
  const selectedDocument = documents.find((document) => document.id === documentId) ?? documents[0];
  const versions = selectedDocument?.versions ?? [];
  const [versionId, setVersionId] = useState(versions[0]?.id ?? "");
  const selectedVersion = versions.find((version) => version.id === versionId) ?? versions[0];
  const [participants, setParticipants] = useState<ParticipantDraft[]>([{ name: "", email: "" }]);
  const [order, setOrder] = useState<"parallel" | "sequential">("parallel");
  const serializedParticipants = useMemo(
    () => JSON.stringify(participants.map((participant, index) => ({
      ...participant,
      order: index + 1,
    }))),
    [participants],
  );

  function changeDocument(nextId: string) {
    setDocumentId(nextId);
    const nextDocument = documents.find((document) => document.id === nextId);
    setVersionId(nextDocument?.versions[0]?.id ?? "");
  }

  function updateParticipant(index: number, field: keyof ParticipantDraft, value: string) {
    setParticipants((current) => current.map((participant, itemIndex) =>
      itemIndex === index ? { ...participant, [field]: value } : participant,
    ));
  }

  return (
    <form action={action} className="workspace-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="documentId" value={selectedDocument?.id ?? ""} />
      <input type="hidden" name="versionId" value={selectedVersion?.id ?? ""} />
      <input type="hidden" name="participants" value={serializedParticipants} />

      <div className="workspace-form-grid">
        <div>
          <label htmlFor="sign-document">Document à signer</label>
          <select
            id="sign-document"
            value={selectedDocument?.id ?? ""}
            onChange={(event) => changeDocument(event.target.value)}
            required
            disabled={documents.length === 0}
          >
            {documents.map((document) => (
              <option key={document.id} value={document.id}>
                {document.title} · {document.documentType.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="sign-version">Version PDF immuable</label>
          <select
            id="sign-version"
            value={selectedVersion?.id ?? ""}
            onChange={(event) => setVersionId(event.target.value)}
            required
            disabled={versions.length === 0}
          >
            {versions.map((version) => (
              <option key={version.id} value={version.id}>
                V{version.versionNumber} · {version.filename} · {formatBytes(version.byteSize)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {selectedVersion ? (
        <p className="auth-copy">
          PDF vérifié · version {selectedVersion.versionNumber} · empreinte SHA-256 enregistrée · ajouté le{" "}
          {new Date(selectedVersion.createdAt).toLocaleDateString("fr-FR")}
        </p>
      ) : (
        <div className="workspace-empty">
          <p>Aucun PDF exploitable avec empreinte SHA-256 n’est disponible. Importez d’abord un PDF dans le coffre documentaire.</p>
        </div>
      )}

      <label htmlFor="sign-title">Objet de la signature</label>
      <input id="sign-title" name="title" required maxLength={200} placeholder="Ex. Contrat de prestation — validation finale" />
      <label htmlFor="sign-message">Message destiné aux signataires (facultatif)</label>
      <textarea id="sign-message" name="message" rows={2} maxLength={2000} placeholder="Précisez le contexte ou les consignes de signature." />

      <label htmlFor="sign-order">Ordre de signature</label>
      <select id="sign-order" name="order" value={order} onChange={(event) => setOrder(event.target.value as "parallel" | "sequential")}>
        <option value="parallel">En parallèle — chacun peut signer immédiatement</option>
        <option value="sequential">Séquentiel — dans l’ordre de la liste</option>
      </select>

      <label htmlFor="sign-expiry">Date limite de signature</label>
      <input id="sign-expiry" name="expiresAt" type="datetime-local" required />

      <section className="workspace-panel" aria-labelledby="sign-participants-title">
        <div className="workspace-section-heading">
          <div>
            <p className="eyebrow">CIRCUIT DE VALIDATION</p>
            <h3 id="sign-participants-title">Signataires ({participants.length}/20)</h3>
          </div>
          <button
            type="button"
            className="quiet-button"
            onClick={() => setParticipants((current) => current.length < 20 ? [...current, { name: "", email: "" }] : current)}
            disabled={participants.length >= 20}
          >
            Ajouter un signataire +
          </button>
        </div>
        {participants.map((participant, index) => (
          <div className="workspace-form-grid" key={index}>
            <div>
              <label htmlFor={"signer-name-" + index}>Signataire {index + 1} — nom complet</label>
              <input
                id={"signer-name-" + index}
                value={participant.name}
                onChange={(event) => updateParticipant(index, "name", event.target.value)}
                maxLength={160}
                autoComplete="name"
                required
                placeholder="Nom et prénom"
              />
            </div>
            <div>
              <label htmlFor={"signer-email-" + index}>Adresse e-mail</label>
              <div className="workspace-form-grid">
                <input
                  id={"signer-email-" + index}
                  type="email"
                  value={participant.email}
                  onChange={(event) => updateParticipant(index, "email", event.target.value)}
                  maxLength={254}
                  autoComplete="email"
                  required
                  placeholder="nom@entreprise.com"
                />
                {participants.length > 1 ? (
                  <button
                    type="button"
                    className="quiet-button"
                    onClick={() => setParticipants((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    aria-label={"Retirer le signataire " + (index + 1)}
                  >
                    Retirer
                  </button>
                ) : null}
              </div>
            </div>
            {order === "sequential" ? <p className="auth-copy">Rang de signature : {index + 1}</p> : null}
          </div>
        ))}
      </section>

      <p className="auth-copy">
        Les liens privés sont générés une seule fois et affichés après création. Transmettez chaque lien uniquement au destinataire correspondant. L’envoi automatique par e-mail sera activé après raccordement du fournisseur de messagerie.
      </p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="workspace-success" role="status">{state.success}</p>}
      {state.invitationLinks?.length ? (
        <div className="workspace-panel" aria-label="Liens privés des signataires">
          <h3>Liens privés à transmettre</h3>
          {state.invitationLinks.map((link) => <p key={link}><code>{link}</code></p>)}
          <p className="auth-copy">Chaque lien donne accès à la demande d’un seul signataire. Ne le publiez pas dans un espace partagé.</p>
        </div>
      ) : null}
      <button className="primary-button" type="submit" disabled={pending || !selectedDocument || !selectedVersion || participants.some((participant) => !participant.name.trim() || !participant.email.trim())}>
        {pending ? "Création du circuit…" : "Créer le circuit et générer les liens sécurisés"}
      </button>
    </form>
  );
}
