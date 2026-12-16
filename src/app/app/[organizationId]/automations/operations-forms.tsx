"use client";

import { useActionState } from "react";
import {
  retryAutomationDeadLetterAction,
  retryAutomationExecutionAction,
} from "./actions";
import styles from "./automations.module.css";

type RecoveryState = { success?: string; error?: string };
type RecoveryAction = (
  previous: RecoveryState,
  formData: FormData,
) => Promise<RecoveryState>;

function RecoveryForm({
  organizationId,
  targetId,
  fieldName,
  action,
  label,
}: {
  organizationId: string;
  targetId: string;
  fieldName: "executionId" | "eventId";
  action: RecoveryAction;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className={styles.recoveryForm}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name={fieldName} value={targetId} />
      <button type="submit" disabled={pending}>{pending ? "Relance…" : label}</button>
      {state.error ? <p className={styles.recoveryError} role="alert">{state.error}</p> : null}
      {state.success ? <p className={styles.recoverySuccess} role="status">{state.success}</p> : null}
    </form>
  );
}

export function RetryExecutionForm({
  organizationId, executionId,
}: { organizationId: string; executionId: string }) {
  return <RecoveryForm organizationId={organizationId} targetId={executionId}
    fieldName="executionId" action={retryAutomationExecutionAction}
    label="Relancer les actions en échec" />;
}

export function RetryDeadLetterForm({
  organizationId, eventId,
}: { organizationId: string; eventId: string }) {
  return <RecoveryForm organizationId={organizationId} targetId={eventId}
    fieldName="eventId" action={retryAutomationDeadLetterAction}
    label="Remettre en file" />;
}
