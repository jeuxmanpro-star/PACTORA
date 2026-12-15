"use client";

import { useActionState, useState } from "react";
import { createSignatureRequestAction, type SignatureRequestState } from "./actions";

type SignerDraft = { name: string; email: string };
const initialState: SignatureRequestState = {};

export function SignatureRequestForm({ organizationId, documentId, documentVersionId }: {
  organizationId: string;
  documentId: string;
  documentVersionId: string;
}) {
  const [state, action, pending] = useActionState(createSignatureRequestAction, initialState);
  const [signers, setSigners] = useState<SignerDraft[]>([{ name: "", email: "" }]);
  const [copied, setCopied] = useState<string | null>(null);
  const serialized = JSON.stringify(signers);

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      setCopied(null);
    }
  }

  return <form action={action} className="sales-form signature-request-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="documentId" value={documentId} />
    <input type="hidden" name="documentVersionId" value={documentVersionId} />
    <input type="hidden" name="signers" value={serialized} />
    <div>
      <p className="eyebrow">DESTINATAIRES</p>
      <h3>Qui doit signer ?</h3>
      <p className="auth-copy">Les signataires recevront un lien individuel. L&apos;ordre indiqué ici est l&apos;ordre obligatoire de signature.</p>
    </div>
    {signers.map((signer, index) => <fieldset className="signature-signer-field" key={index}>
      <legend>Signataire {index + 1} · étape {index + 1}</legend>
      <label>Nom complet<input required minLength={2} maxLength={120} value={signer.name} onChange={(event) => setSigners((current) => current.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} /></label>
      <label>Adresse e-mail<input required type="email" maxLength={254} value={signer.email} onChange={(event) => setSigners((current) => current.map((item, i) => i === index ? { ...item, email: event.target.value } : item))} /></label>
      {signers.length > 1 && <button className="quiet-button" type="button" onClick={() => setSigners((current) => current.filter((_, i) => i !== index))}>Retirer</button>}
    </fieldset>)}
    <button className="quiet-button" type="button" disabled={signers.length >= 10} onClick={() => setSigners((current) => [...current, { name: "", email: "" }])}>+ Ajouter un signataire</button>
    <label>Délai de validité<select name="expiresInDays" defaultValue="7"><option value="1">1 jour</option><option value="3">3 jours</option><option value="7">7 jours</option></select></label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="auth-success" role="status">{state.success}</p>}
    {state.invitationLinks && <div className="signature-link-results">
      <h4>Liens individuels à transmettre</h4>
      {state.invitationLinks.map((invitation) => <article className="signature-link-card" key={invitation.email}>
        <div><strong>{invitation.name}</strong><span>{invitation.email}</span><span className={`signature-email-status status-${invitation.emailStatus}`}>{invitation.emailStatus === "sent" ? "E-mail transmis au fournisseur" : invitation.emailStatus === "not_configured" ? "Envoi non configuré" : invitation.emailStatus === "failed" ? "Échec d’envoi — lien manuel disponible" : "Suivi d’envoi à vérifier"}</span><small>{invitation.url}</small></div>
        <button className="quiet-button" type="button" onClick={() => copyLink(invitation.url)}>{copied === invitation.url ? "Copié" : "Copier le lien"}</button>
      </article>)}
      <p className="auth-copy">Important : ces liens ne seront plus affichés après avoir quitté ou actualisé cette page. Transmettez-les maintenant par un canal fiable.</p>
    </div>}
    <button className="sales-submit" type="submit" disabled={pending}>{pending ? "Création sécurisée…" : "Créer la demande de signature"}</button>
  </form>;
}
