"use client";

import { useActionState } from "react";
import Link from "next/link";
import {
  createSignatureEvidenceVaultAction,
  type EvidenceVaultState,
} from "@/app/app/[organizationId]/files/signature-evidence-vault-actions";

const initialState: EvidenceVaultState = {};

type VaultRecord = { id: string; snapshot_sha256: string; event_count: number; signer_count: number; created_at: string };

export function SignatureEvidenceVault({
  organizationId, documentId, requestId, finalizationId, vaults,
}: {
  organizationId: string;
  documentId: string;
  requestId: string;
  finalizationId: string;
  vaults: VaultRecord[];
}) {
  const [state, action, pending] = useActionState(createSignatureEvidenceVaultAction, initialState);
  return (
    <section className="workspace-section">
      <div className="workspace-section-heading">
        <div>
          <p className="eyebrow">PACTORA EVIDENCE VAULT</p>
          <h2>Coffre de preuves immuables</h2>
        </div>
      </div>
      <p>Constituez un instantané autonome réunissant les empreintes du PDF, la version source, les consentements, les placements et toute la chronologie disponible. Chaque coffre est conservé séparément et ne peut plus être modifié.</p>
      <form action={action} className="form-stack">
        <input type="hidden" name="organizationId" value={organizationId} />
        <input type="hidden" name="documentId" value={documentId} />
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="finalizationId" value={finalizationId} />
        <button className="primary-button" type="submit" disabled={pending}>
          {pending ? "Constitution du dossier…" : "Sceller un nouvel instantané de preuve"}
        </button>
      </form>
      {state.error ? <p role="alert">{state.error}</p> : null}
      {state.success ? <p role="status">{state.success}</p> : null}
      {state.vaultId ? (
        <div className="file-card">
          <div><h3>Nouveau coffre créé</h3><p>{state.vaultId}</p></div>
          <div className="file-actions">
            <Link className="quiet-button" href={`/app/${organizationId}/files/evidence-vault/${state.vaultId}`}>Exporter JSON ↗</Link>
            <Link className="quiet-button" href={`/app/${organizationId}/files/evidence-vault/${state.vaultId}?format=pdf`}>Certificat PDF ↗</Link>
          </div>
        </div>
      ) : null}
      {vaults.length ? (
        <div className="file-list">
          {vaults.map((vault) => (
            <article className="file-card" key={vault.id}>
              <span className="file-icon">EV</span>
              <div>
                <h3>Instantané du {new Date(vault.created_at).toLocaleString("fr-FR")}</h3>
                <p>{vault.signer_count} signataire(s) · {vault.event_count} événement(s)</p>
                <p>SHA-256 : {vault.snapshot_sha256}</p>
              </div>
              <div className="file-actions">
                <Link className="file-open" href={`/app/${organizationId}/files/evidence-vault/${vault.id}`}>JSON ↗</Link>
                <Link className="file-open" href={`/app/${organizationId}/files/evidence-vault/${vault.id}?format=pdf`}>PDF ↗</Link>
              </div>
            </article>
          ))}
        </div>
      ) : <div className="workspace-empty"><p>Aucun instantané de preuve n’a encore été scellé.</p></div>}
      <p className="field-hint">Les exports sont privés et réservés aux responsables actifs de l’organisation. L’empreinte du coffre couvre la représentation canonique JSONB enregistrée par PostgreSQL.</p>
    </section>
  );
}
