"use client";

import { useActionState, useState } from "react";
import { createSignatureRequestAction, type CreateSignatureRequestState } from "./actions";

type VersionOption = { id: string; version_number: number; original_filename: string };
type MemberOption = { userId: string; name: string; email: string };

export function CreateSignatureRequestForm({
  organizationId,
  documentId,
  documentTitle,
  versions,
  members,
}: {
  organizationId: string;
  documentId: string;
  documentTitle: string;
  versions: VersionOption[];
  members: MemberOption[];
}) {
  const [state, action, pending] = useActionState<CreateSignatureRequestState, FormData>(
    createSignatureRequestAction,
    {},
  );
  const [copied, setCopied] = useState(false);
  const [signerKind, setSignerKind] = useState<"external" | "internal">("external");

  async function copyLink() {
    if (!state.signingUrl) return;
    try {
      await navigator.clipboard.writeText(state.signingUrl);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return <form action={action} className="sales-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <div className="sales-form-grid">
      <label>Version exacte du document
        <select name="documentVersionId" defaultValue={versions[0]?.id} required>
          {versions.map((version) => <option value={version.id} key={version.id}>V{version.version_number} — {version.original_filename}</option>)}
        </select>
      </label>
      <label>Délai de signature
        <select name="expiryDays" defaultValue="7">
          <option value="1">24 heures</option>
          <option value="3">3 jours</option>
          <option value="7">7 jours</option>
          <option value="14">14 jours</option>
          <option value="30">30 jours</option>
        </select>
      </label>
    </div>
    <label>Intitulé de la demande
      <input name="title" required minLength={2} maxLength={180} defaultValue={documentTitle} />
    </label>
    <label>Type de signataire
      <select name="signerKind" value={signerKind} onChange={(event) => setSignerKind(event.target.value as "external" | "internal")}>
        <option value="external">Externe — lien sécurisé à usage unique</option>
        <option value="internal">Membre de l'organisation — compte Pactora</option>
      </select>
    </label>
    {signerKind === "external" ? <div className="sales-form-grid">
      <label>Nom du signataire externe
        <input name="signerName" required minLength={2} maxLength={160} placeholder="Nom complet" />
      </label>
      <label>E-mail du signataire
        <input name="signerEmail" type="email" required maxLength={254} placeholder="signataire@exemple.com" />
      </label>
    </div> : <label>Membre à inviter
      <select name="internalUserId" required disabled={members.length === 0} defaultValue="">
        <option value="" disabled>Choisir un membre actif</option>
        {members.map((member) => <option key={member.userId} value={member.userId}>{member.name} — {member.email}</option>)}
      </select>
      {members.length === 0 && <span className="team-governance-note">Aucun membre actif disponible pour une signature interne.</span>}
    </label>}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <div className="auth-success" role="status">
      <p>{state.success}</p>
      {state.signingUrl && <div className="signature-link-result">
        <a href={state.signingUrl} target="_blank" rel="noreferrer">{state.signingUrl}</a>
        <button type="button" className="quiet-button" onClick={copyLink}>{copied ? "Lien copié" : "Copier le lien"}</button>
      </div>}
    </div>}
    <p className="team-governance-note">{signerKind === "external" ? "Le lien est secret et à usage unique. L&apos;envoi par e-mail ou SMS n&apos;est pas encore activé : transmettez-le par un canal sûr." : "Le membre doit se connecter à son compte Pactora. Aucun jeton externe n&apos;est créé."}</p>
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Création sécurisée…" : "Créer la demande de signature"}</button>
  </form>;
}
