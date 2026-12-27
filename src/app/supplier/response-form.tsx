"use client";

import { useActionState } from "react";
import { submitSupplierResponseAction } from "../actions";

const initialState: { error?: string; success?: string } = {};

export function SupplierResponseForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(submitSupplierResponseAction, initialState);
  return (
    <form action={action} className="supplier-response-form">
      <input type="hidden" name="token" value={token} />
      <label className="form-field">
        <span>Votre décision</span>
        <select name="decision" defaultValue="accepted" required>
          <option value="accepted">J’accepte la commande</option>
          <option value="declined">Je décline la commande</option>
          <option value="change_requested">Je demande une modification</option>
        </select>
      </label>
      <label className="form-field">
        <span>Date de livraison proposée (si modification)</span>
        <input type="date" name="proposedDate" />
      </label>
      <label className="form-field">
        <span>Message complémentaire</span>
        <textarea name="message" rows={4} maxLength={3000} placeholder="Précisions, réserves ou conditions éventuelles…" />
      </label>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
      <button className="button-primary" type="submit" disabled={pending || Boolean(state.success)}>
        {pending ? "Transmission…" : "Transmettre ma réponse"}
      </button>
      <p className="text-xs text-[var(--muted)]">Votre réponse sera enregistrée dans l’historique de la commande.</p>
    </form>
  );
}
