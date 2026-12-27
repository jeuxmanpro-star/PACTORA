"use client";
import { useActionState } from "react";
import styles from "../organization-settings.module.css";
import { updatePlatformBillingIdentityAction, type PlatformBillingIdentityActionState } from "./actions";
const initialState: PlatformBillingIdentityActionState = {};

export function PlatformBillingIdentityForm({ organizationId, initial }: {
  organizationId: string;
  initial: { billingEmail: string; legalName: string; countryCode: string };
}) {
  const [state, action, pending] = useActionState(updatePlatformBillingIdentityAction, initialState);
  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <section className={styles.group} aria-labelledby="platform-billing-identity-title">
        <div className={styles.groupHeading}>
          <span>01 / IDENTITÉ PACTORA</span>
          <h2 id="platform-billing-identity-title">Coordonnées de facturation</h2>
          <p>Ces informations servent uniquement aux futurs documents de facturation de l’abonnement PACTORA. Elles ne modifient pas les factures émises par votre organisation.</p>
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>Dénomination légale <span>*</span>
            <input name="legalName" required minLength={2} maxLength={180} defaultValue={initial.legalName} autoComplete="organization" />
          </label>
          <label className={styles.field}>E-mail de facturation <span>*</span>
            <input name="billingEmail" type="email" required maxLength={254} defaultValue={initial.billingEmail} autoComplete="email" />
          </label>
          <label className={styles.field}>Pays de facturation (ISO 3166-1 alpha-2) <span>*</span>
            <input name="countryCode" required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" defaultValue={initial.countryCode} autoCapitalize="characters" />
            <small>Exemple : BF pour le Burkina Faso, CI pour la Côte d’Ivoire.</small>
          </label>
        </div>
      </section>
      {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
      {state.success ? <p className={styles.success} role="status">{state.success}</p> : null}
      <div className={styles.footer}>
        <p>La base vérifie le rôle propriétaire/administrateur et journalise les changements. Aucun paiement n’est déclenché par cet enregistrement.</p>
        <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer l’identité"}</button>
      </div>
    </form>
  );
}
