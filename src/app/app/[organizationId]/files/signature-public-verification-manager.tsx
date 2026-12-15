"use client";

import { useActionState } from "react";
import {
  createPublicVerificationAction,
  revokePublicVerificationAction,
  type PublicVerificationState,
} from "./signature-public-verification-actions";

const initialState: PublicVerificationState = {};

export function SignaturePublicVerificationManager({
  organizationId,
  documentId,
  requestId,
  finalizationId,
  activeVerification,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
  finalizationId: string;
  activeVerification: { id: string; createdAt: string } | null;
}) {
  const [createState, createAction, creating] = useActionState(createPublicVerificationAction, initialState);
  const [revokeState, revokeAction, revoking] = useActionState(revokePublicVerificationAction, initialState);

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">VÉRIFICATION PUBLIQUE</p><h2>Partager une preuve d’intégrité</h2></div>
        <span>{activeVerification ? "Lien actif" : "Non partagé"}</span>
      </div>
      <p>Créez un lien révocable permettant à un tiers de contrôler que le PDF final conservé par Pactora correspond toujours à son empreinte enregistrée. Aucun nom, e-mail ou détail privé des signataires n’est rendu public.</p>
      {activeVerification ? (
        <>
          <p className="team-governance-note">Un lien est actif depuis le {new Date(activeVerification.createdAt).toLocaleString("fr-FR")}. Le secret n’est affiché qu’au moment de sa création ; recréez un lien pour obtenir une nouvelle URL et révoquer l’ancienne.</p>
          <form action={revokeAction}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <input type="hidden" name="documentId" value={documentId} />
            <input type="hidden" name="requestId" value={requestId} />
            <input type="hidden" name="finalizationId" value={finalizationId} />
            <input type="hidden" name="verificationId" value={activeVerification.id} />
            <button className="quiet-button" type="submit" disabled={revoking}>
              {revoking ? "Révocation…" : "Révoquer le lien public"}
            </button>
          </form>
        </>
      ) : null}
      <form action={createAction} className="signature-finalization-form">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="documentId" value={documentId} />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="finalizationId" value={finalizationId} />
        <button className="primary-button" type="submit" disabled={creating}>
          {creating ? "Création du lien…" : activeVerification ? "Renouveler le lien de vérification" : "Créer un lien de vérification public"}
        </button>
      </form>
      {createState.error ? <p className="auth-error" role="alert">{createState.error}</p> : null}
      {revokeState.error ? <p className="auth-error" role="alert">{revokeState.error}</p> : null}
      {revokeState.success ? <p className="team-governance-note" role="status">{revokeState.success}</p> : null}
      {createState.verificationPath ? (
        <div className="workspace-empty">
          <p role="status">{createState.success}</p>
          <a href={createState.verificationPath} target="_blank" rel="noreferrer">{createState.verificationPath}</a>
          <button type="button" className="quiet-button" onClick={() => navigator.clipboard.writeText(window.location.origin + createState.verificationPath)}>
            Copier le lien public
          </button>
        </div>
      ) : createState.success ? <p className="team-governance-note" role="status">{createState.success}</p> : null}
      <p className="team-governance-note">Cette page confirme uniquement l’intégrité des octets du PDF final et les métadonnées techniques publiées. Elle ne certifie ni l’identité des signataires ni une signature électronique qualifiée.</p>
    </section>
  );
}
