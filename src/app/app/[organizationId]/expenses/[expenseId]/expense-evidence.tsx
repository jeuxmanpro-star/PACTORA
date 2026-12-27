"use client";

import { useActionState } from "react";
import { uploadExpenseEvidenceAction, type ExpenseActionState } from "../../expense-actions";

export function ExpenseEvidenceUpload({ organizationId, expenseId }: {
  organizationId: string;
  expenseId: string;
}) {
  const [state, action, pending] = useActionState<ExpenseActionState, FormData>(
    uploadExpenseEvidenceAction,
    {},
  );

  return (
    <form action={action} className="expense-evidence-upload">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="expenseId" value={expenseId} />
      <label>
        Ajouter le reçu ou la facture fournisseur
        <input
          type="file"
          name="evidence"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          required
          disabled={pending}
        />
      </label>
      <p className="expense-muted">JPG, PNG, WebP ou PDF · 12 Mo maximum. Le fichier original est conservé sans modification.</p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
      <button className="quiet-button" type="submit" disabled={pending}>
        {pending ? "Envoi et vérification…" : "Joindre le justificatif"}
      </button>
    </form>
  );
}
