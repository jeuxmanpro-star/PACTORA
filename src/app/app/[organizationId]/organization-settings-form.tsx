"use client";

import { useActionState } from "react";
import { updateOrganizationSettingsAction, type OrganizationSettingsActionState } from "./settings-actions";
import styles from "./organization-settings.module.css";

type OrganizationSettingsFormProps = {
  organizationId: string;
  initial: {
    name: string;
    legal_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
    address_line1: string | null;
    address_line2: string | null;
    city: string | null;
    region: string | null;
    postal_code: string | null;
    country_code: string;
    currency_code: string;
    timezone: string;
    locale: string;
  };
};

const initialState: OrganizationSettingsActionState = {};

export function OrganizationSettingsForm({ organizationId, initial }: OrganizationSettingsFormProps) {
  const [state, formAction, pending] = useActionState(updateOrganizationSettingsAction, initialState);

  return (
    <form action={formAction} className={styles.form}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <section className={styles.group} aria-labelledby="identity-title">
        <div className={styles.groupHeading}>
          <span>01 / IDENTITÉ</span>
          <h2 id="identity-title">Informations de l’organisation</h2>
          <p>Les informations de référence utilisées dans votre espace de travail.</p>
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>Nom affiché <span>*</span>
            <input name="name" required minLength={2} maxLength={160} defaultValue={initial.name} />
          </label>
          <label className={styles.field}>Dénomination légale
            <input name="legalName" maxLength={180} defaultValue={initial.legal_name ?? ""} placeholder="Nom enregistré, si applicable" />
          </label>
          <label className={styles.field}>E-mail professionnel
            <input name="contactEmail" type="email" maxLength={254} defaultValue={initial.contact_email ?? ""} placeholder="contact@entreprise.com" />
          </label>
          <label className={styles.field}>Téléphone
            <input name="contactPhone" type="tel" maxLength={40} defaultValue={initial.contact_phone ?? ""} placeholder="+226 ..." />
          </label>
        </div>
      </section>

      <section className={styles.group} aria-labelledby="address-title">
        <div className={styles.groupHeading}>
          <span>02 / ADRESSE</span>
          <h2 id="address-title">Localisation professionnelle</h2>
          <p>Adresse de référence de l’organisation. Les champs secondaires restent facultatifs.</p>
        </div>
        <div className={styles.grid}>
          <label className={`${styles.field} ${styles.wide}`}>Adresse — ligne 1
            <input name="addressLine1" maxLength={180} defaultValue={initial.address_line1 ?? ""} />
          </label>
          <label className={`${styles.field} ${styles.wide}`}>Complément d’adresse
            <input name="addressLine2" maxLength={180} defaultValue={initial.address_line2 ?? ""} />
          </label>
          <label className={styles.field}>Ville
            <input name="city" maxLength={100} defaultValue={initial.city ?? ""} />
          </label>
          <label className={styles.field}>Région / Province
            <input name="region" maxLength={100} defaultValue={initial.region ?? ""} />
          </label>
          <label className={styles.field}>Code postal
            <input name="postalCode" maxLength={24} defaultValue={initial.postal_code ?? ""} />
          </label>
          <label className={styles.field}>Code pays (ISO)
            <input name="countryCode" required minLength={2} maxLength={2} pattern="[A-Z]{2}" defaultValue={initial.country_code} />
          </label>
        </div>
      </section>

      <section className={styles.group} aria-labelledby="regional-title">
        <div className={styles.groupHeading}>
          <span>03 / PARAMÈTRES RÉGIONAUX</span>
          <h2 id="regional-title">Langue, devise et fuseau horaire</h2>
          <p>Ces préférences définissent le contexte d’affichage et de traitement des opérations.</p>
        </div>
        <div className={styles.grid}>
          <label className={styles.field}>Devise de référence
            <select name="currencyCode" defaultValue={initial.currency_code}>
              <option value="XOF">XOF — Franc CFA BCEAO</option>
              <option value="EUR">EUR — Euro</option>
              <option value="USD">USD — Dollar américain</option>
              <option value="GBP">GBP — Livre sterling</option>
              <option value="CAD">CAD — Dollar canadien</option>
              <option value="CHF">CHF — Franc suisse</option>
            </select>
          </label>
          <label className={styles.field}>Langue
            <select name="locale" defaultValue={initial.locale}>
              <option value="fr-FR">Français</option>
              <option value="en-US">English</option>
            </select>
          </label>
          <label className={`${styles.field} ${styles.wide}`}>Fuseau horaire (IANA)
            <input name="timezone" required maxLength={80} defaultValue={initial.timezone} list="pactora-timezones" />
            <datalist id="pactora-timezones">
              <option value="Africa/Ouagadougou" />
              <option value="Africa/Abidjan" />
              <option value="Africa/Dakar" />
              <option value="Africa/Lagos" />
              <option value="Europe/Paris" />
              <option value="Europe/London" />
              <option value="America/New_York" />
              <option value="America/Toronto" />
              <option value="UTC" />
            </datalist>
            <small>Exemple : Africa/Ouagadougou. Le serveur vérifie que le fuseau existe.</small>
          </label>
        </div>
      </section>

      {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
      {state.success ? <p className={styles.success} role="status">{state.success}</p> : null}
      <div className={styles.footer}>
        <p>Les modifications sont réservées aux administrateurs et inscrites dans le journal d’activité.</p>
        <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer les paramètres"}</button>
      </div>
    </form>
  );
}
