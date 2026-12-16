"use client";

import { useActionState } from "react";
import { decideAutomationApprovalAction } from "./actions";

const initialState: { success?: string; error?: string } = {};

export function ApprovalDecisionForm({ organizationId, approvalId }: { organizationId: string; approvalId: string }) {
  const [state, action, pending] = useActionState(decideAutomationApprovalAction, initialState);
  return (
    <form action={action} className="automation-approval-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="approvalId" value={approvalId} />
      <label>
        Note de décision <span>(facultatif)</span>
        <input name="note" maxLength={500} placeholder="Motif ou précision…" />
      </label>
      <div className="automation-approval-actions">
        <button type="submit" name="decision" value="approve" disabled={pending}> {pending ? "Traitement…" : "Approuver"} </button>
        <button type="submit" name="decision" value="reject" className="is-danger" disabled={pending}>Rejeter</button>
      </div>
      {state.error ? <p className="automation-feedback is-error" role="alert">{state.error}</p> : null}
      {state.success ? <p className="automation-feedback" role="status">{state.success}</p> : null}
    </form>
  );
}
