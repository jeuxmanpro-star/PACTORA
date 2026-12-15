"use client";

import { useActionState } from "react";
import { uploadSignatureAssetAction, type SignatureAssetActionState } from "./asset-actions";

const initialState: SignatureAssetActionState = {};

export function SignatureAssetUploadForm({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(uploadSignatureAssetAction, initialState);
  return (
    <form action={action} className="sales-form" encType="multipart/form-data">
      <input type="hidden" name="organizationId" value={organizationId} />
      <div className="sales-form-grid">
        <label>Nom de l’actif
          <input name="label" minLength={2} maxLength={100} required placeholder="Ex. Signature du gérant" />
        </label>
        <label>Type
          <select name="assetType" defaultValue="signature">
            <option value="signature">Signature</option>
            <option value="stamp">Tampon / cachet</option>
          </select>
        </label>
      </div>
      <label>Fichier PNG transparent (8 Mio maximum)
        <input name="file" type="file" accept="image/png,.png" required />
      </label>
      <p className="team-governance-note">Les actifs sont stockés dans un espace privé propre à l’organisation. Les formats autres que PNG ne sont pas acceptés dans cette première version.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
      <button className="sales-submit" type="submit" disabled={pending}>
        {pending ? "Enregistrement sécurisé…" : "Ajouter à la bibliothèque"}
      </button>
    </form>
  );
}
