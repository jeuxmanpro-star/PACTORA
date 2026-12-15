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
  activeVerification: { id: string; publicReference: string; createdAt: string } | null;
}) {
  const [createState, createAction, creating] = useActionState(createPublicVerificationAction, initialState);
  const [revokeState, revokeAction, revoking] = useActionState(revokePublicVerificationAction, initialState);

  return (
    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div><p className="eyebrow">VÉRIFICATION PUBLIQUE</p><h2>Partager une preuve d’intégrité</h2></div>
        <span>{activeVerification ? "Lien actif" : "Non partagé"}</span>
      </div>
      <p>Un tiers peut vérifier l’intégrité du PDF final conservé par Pactora et comparer l’empreinte de son propre fichier. Aucun nom, e-mail, titre de document ni détail privé des signataires n’est publié.</p>
      {activeVerification ? (
        <>
          <p className="team-governance-note">
            Référence {activeVerification.publicReference} · lien actif depuis le {new Date(activeVerification.createdAt).toLocaleString("fr-FR")}.
            Le secret n’est affiché qu’à sa création. Le renouvellement révoque automatiquement l’ancien lien.
          </p>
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
          {creating ? "Création du lien…" : activeVerification ? "Renouveler le lien" : "Créer un lien de vérification public"}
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
      <p className="team-governance-note">
        Ce contrôle confirme uniquement l’intégrité des octets et les métadonnées techniques publiées. Il ne certifie ni l’identité des signataires ni une signature électronique qualifiée.
      </p>
    </section>
  );
}
