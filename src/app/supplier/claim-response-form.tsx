"use client";

import { useActionState } from "react";
import { submitSupplierClaimResponseAction } from "../../claim-actions";

const initialState: { error?: string; success?: string } = {};

export function SupplierClaimResponseForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(submitSupplierClaimResponseAction, initialState);
  return (
    <form action={action} className="supplier-response-form">
      <input type="hidden" name="token" value={token} />
      <label className="form-field">
        <span>Votre décision</span>
        <select name="decision" defaultValue="accept_claim" required>
          <option value="accept_claim">J’accepte la réclamation</option>
          <option value="contest_claim">Je conteste la réclamation</option>
          <option value="propose_resolution">Je propose une résolution</option>
        </select>
      </label>
      <label className="form-field">
        <span>Résolution proposée (si applicable)</span>
        <select name="proposedResolution" defaultValue="">
          <option value="">Choisir une résolution</option>
          <option value="replacement_goods">Remplacement des marchandises</option>
          <option value="supplier_credit_note">Avoir fournisseur</option>
          <option value="refund">Remboursement</option>
          <option value="price_correction">Correction du prix</option>
          <option value="written_explanation">Explication écrite</option>
        </select>
      </label>
      <label className="form-field">
        <span>Montant proposé en unité mineure (si applicable)</span>
        <input type="number" name="proposedAmountMinor" min="0" step="1" inputMode="numeric" placeholder="Ex. 150000" />
      </label>
      <label className="form-field">
        <span>Votre réponse détaillée</span>
        <textarea name="message" rows={4} maxLength={3000} placeholder="Expliquez votre décision ou votre proposition…" />
      </label>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
      <button className="button-primary" type="submit" disabled={pending || Boolean(state.success)}>
        {pending ? "Transmission…" : "Transmettre ma réponse"}
      </button>
      <p className="text-xs text-[var(--muted)]">Votre réponse sera associée au dossier de réclamation et conservée dans son historique.</p>
    </form>
  );
}
