"use client";

import { useActionState } from "react";
import {
  saveInstitutionalVerificationAction,
  submitInstitutionalVerificationAction,
  type InstitutionalVerificationState,
} from "./institutional-verification-actions";

const initial: InstitutionalVerificationState = {};

const statusLabels: Record<string, string> = {
  draft: "Brouillon",
  submitted: "Soumis",
  needs_information: "Informations requises",
  verified: "Vérifié",
  rejected: "Refusé",
};

const eventLabels: Record<string, string> = {
  profile_saved: "Dossier enregistré",
  submitted: "Dossier transmis au contrôle",
  information_requested: "Compléments demandés",
  verified: "Vérification confirmée",
  rejected: "Dossier refusé",
  provider_check_started: "Contrôle externe démarré",
  provider_check_completed: "Contrôle externe terminé",
};

export function InstitutionalVerificationForm({
  organizationId, profile, reviewEvents, canEdit,
}: {
  organizationId: string;
  canEdit: boolean;
  reviewEvents: Array<{
    id: string;
    event_type: string;
    status_before: string | null;
    status_after: string | null;
    created_at: string;
  }>;
  profile: {
    legal_name: string; entity_type: string; registration_country: string;
    registration_number: string; tax_identifier: string | null; registered_address: string;
    contact_email: string; contact_phone: string | null; website_url: string | null;
    verification_status: string;
  } | null;
}) {
  const [state, saveAction, saving] = useActionState(saveInstitutionalVerificationAction, initial);
  const [submitState, submitAction, submitting] = useActionState(submitInstitutionalVerificationAction, initial);
  const locked = !canEdit || ["submitted","verified","rejected"].includes(profile?.verification_status ?? "");
  return (
    <div className="institutional-verification-layout">
      <section className="workspace-section">
        <div className="workspace-section-heading">
          <div><p className="eyebrow">DOSSIER D’IDENTITÉ LÉGALE</p><h2>Informations déclarées</h2></div>
          <span className={`document-status status-${profile?.verification_status ?? "draft"}`}>{profile?.verification_status ?? "draft"}</span>
        </div>
        <p>Renseignez les informations officielles de l’organisation. Ces données sont une déclaration de l’organisation tant qu’une vérification indépendante n’a pas été effectuée.</p>
        <form action={saveAction} className="form-stack">
          <input type="hidden" name="organizationId" value={organizationId}/>
          <label className="field-label">Dénomination légale<input name="legalName" required minLength={2} maxLength={180} defaultValue={profile?.legal_name ?? ""} disabled={locked}/></label>
          <label className="field-label">Type d’entité
            <select name="entityType" defaultValue={profile?.entity_type ?? "company"} disabled={locked}>
              <option value="company">Société / entreprise</option><option value="individual_business">Activité individuelle</option>
              <option value="sole_proprietorship">Entreprise individuelle</option><option value="association">Association</option>
              <option value="nonprofit">Organisation à but non lucratif</option><option value="public_institution">Institution publique</option><option value="other">Autre</option>
            </select>
          </label>
          <label className="field-label">Pays d’immatriculation (ISO 3166-1 alpha-2)<input name="registrationCountry" required pattern="[A-Z]{2}" maxLength={2} defaultValue={profile?.registration_country ?? "BF"} disabled={locked}/></label>
          <label className="field-label">Numéro d’immatriculation / registre<input name="registrationNumber" required minLength={2} maxLength={100} defaultValue={profile?.registration_number ?? ""} disabled={locked}/></label>
          <label className="field-label">Identifiant fiscal (facultatif)<input name="taxIdentifier" maxLength={100} defaultValue={profile?.tax_identifier ?? ""} disabled={locked}/></label>
          <label className="field-label">Adresse légale complète<textarea name="registeredAddress" required minLength={5} maxLength={300} defaultValue={profile?.registered_address ?? ""} disabled={locked}/></label>
          <label className="field-label">E-mail officiel<input name="contactEmail" type="email" required maxLength={254} defaultValue={profile?.contact_email ?? ""} disabled={locked}/></label>
          <label className="field-label">Téléphone officiel<input name="contactPhone" type="tel" maxLength={40} defaultValue={profile?.contact_phone ?? ""} disabled={locked}/></label>
          <label className="field-label">Site officiel (HTTPS)<input name="websiteUrl" type="url" placeholder="https://..." defaultValue={profile?.website_url ?? ""} disabled={locked}/></label>
          {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
          {state.success ? <p className="team-governance-note" role="status">{state.success}</p> : null}
          {canEdit && !locked ? <button className="primary-button" type="submit" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer le dossier"}</button> : null}
        </form>
      </section>
      <section className="workspace-section">
        <p className="eyebrow">PROCESSUS DE VÉRIFICATION</p><h2>De la déclaration à la confiance</h2>
        <ol className="verification-steps">
          <li><strong>Déclaration</strong><span>Les responsables renseignent l’identité légale.</span></li>
          <li><strong>Soumission</strong><span>Le dossier est figé et transmis à l’étape de contrôle.</span></li>
          <li><strong>Contrôle indépendant</strong><span>Un prestataire ou un opérateur autorisé devra vérifier les justificatifs et les sources officielles.</span></li>
          <li><strong>Attestation</strong><span>Un statut vérifié ne sera attribué qu’après une preuve de contrôle authentifiée.</span></li>
        </ol>
        <p className="field-hint">Statut actuel : <strong>{statusLabels[profile?.verification_status ?? "draft"] ?? "Brouillon"}</strong>. Un dossier soumis n’est pas un dossier vérifié. Les connecteurs de confiance et les justificatifs chiffrés seront activés dans un bloc ultérieur.</p>
        <section className="workspace-subsection" aria-labelledby="verification-history-title">
          <div className="workspace-section-heading">
            <div><p className="eyebrow">TRAÇABILITÉ</p><h3 id="verification-history-title">Historique du dossier</h3></div>
            <span className="field-hint">{reviewEvents.length} événement{reviewEvents.length > 1 ? "s" : ""}</span>
          </div>
          {reviewEvents.length ? (
            <ol className="verification-steps" aria-label="Historique chronologique des événements">
              {reviewEvents.map((event) => (
                <li key={event.id}>
                  <strong>{eventLabels[event.event_type] ?? "Événement de vérification"}</strong>
                  <span>
                    {event.status_before && event.status_after
                      ? `${statusLabels[event.status_before] ?? event.status_before} → ${statusLabels[event.status_after] ?? event.status_after}`
                      : statusLabels[event.status_after ?? "draft"] ?? "État du dossier"}
                  </span>
                  <time dateTime={event.created_at}>{new Date(event.created_at).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}</time>
                </li>
              ))}
            </ol>
          ) : (
            <p className="field-hint">Aucun événement enregistré pour le moment. Les enregistrements et décisions apparaîtront ici.</p>
          )}
        </section>
        {canEdit && profile?.verification_status === "draft" ? (
          <form action={submitAction}>
            <input type="hidden" name="organizationId" value={organizationId}/>
            {submitState.error ? <p className="auth-error" role="alert">{submitState.error}</p> : null}
            {submitState.success ? <p className="team-governance-note" role="status">{submitState.success}</p> : null}
            <button className="primary-button" type="submit" disabled={submitting}>Soumettre le dossier</button>
          </form>
        ) : null}
      </section>
    </div>
  );
}
