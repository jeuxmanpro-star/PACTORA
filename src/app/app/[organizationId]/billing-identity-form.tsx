"use client";

import { useActionState } from "react";
import { saveBillingIdentityAction, type BillingIdentityActionState } from "./billing-actions";
import styles from "./billing.module.css";

const initialState: BillingIdentityActionState = {};

type Props = {
  organizationId: string;
  email: string;
  legalName: string;
  countryCode: string;
};

export function BillingIdentityForm({ organizationId, email, legalName, countryCode }: Props) {
  const [state, formAction, pending] = useActionState(saveBillingIdentityAction, initialState);

  return (
    <form action={formAction} className={styles.identityForm}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <label>
        E-mail de facturation
        <input name="billingEmail" type="email" required maxLength={254} defaultValue={email} autoComplete="email" />
      </label>
      <label>
        Dénomination légale
        <input name="legalName" required minLength={2} maxLength={180} defaultValue={legalName} />
      </label>
      <label>
        Pays de facturation (ISO 3166-1 alpha-2)
        <input name="countryCode" required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" defaultValue={countryCode} />
      </label>
      {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
      {state.success ? <p className={styles.success} role="status">{state.success}</p> : null}
      <div className={styles.formFooter}>
        <p>Ces données identifient le payeur de l’abonnement PACTORA. Elles ne modifient pas l’identité commerciale de votre organisation.</p>
        <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer"}</button>
      </div>
    </form>
  );
}
