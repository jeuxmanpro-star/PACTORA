"use client";

import Link from "next/link";
import { useActionState } from "react";
import { saveAutomationRuleAction } from "./actions";
import styles from "./rule-editor.module.css";

const initialState: { success?: string; error?: string } = {};
const events = [
  ["invoice.issued", "Facture émise"], ["quote.issued", "Devis émis"], ["quote.accepted", "Devis accepté"],
  ["contact.created", "Contact créé"], ["contact.updated", "Contact modifié"], ["contact.archived", "Contact archivé"],
  ["payment.recorded", "Paiement enregistré"], ["refund.recorded", "Remboursement enregistré"],
  ["expense.submitted", "Dépense soumise"], ["expense.approved", "Dépense approuvée"], ["expense.rejected", "Dépense rejetée"],
  ["document.uploaded", "Document téléversé"], ["document.version_created", "Nouvelle version de document"],
  ["invoice.overdue", "Facture en retard"], ["credit_note.issued", "Avoir émis"],
  ["contract.approval_requested", "Approbation de contrat demandée"], ["obligation.due_soon", "Échéance contractuelle proche"],
  ["obligation.overdue", "Obligation en retard"], ["contract.completed", "Contrat terminé"],
  ["signature.request_created", "Demande de signature créée"], ["signature.signer_completed", "Signature terminée"],
  ["signature.declined", "Signature refusée"], ["signature.expired", "Demande de signature expirée"],
  ["verification.created", "Vérification créée"], ["verification.revoked", "Vérification révoquée"],
  ["subscription.payment_failed", "Paiement d’abonnement échoué"], ["usage.threshold_reached", "Seuil d’utilisation atteint"],
] as const;

export function AutomationRuleEditor({ organizationId }: { organizationId: string }) {
  const [state, action, pending] = useActionState(saveAutomationRuleAction, initialState);
  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <section className={styles.panel}>
        <p className={styles.eyebrow}>01 / IDENTITÉ</p>
        <h2>Nommer la règle</h2>
        <label>Nom de la règle<input name="name" required minLength={2} maxLength={120} placeholder="Ex. Prévenir l’équipe à chaque facture émise" /></label>
        <label>Description <span>(facultatif)</span><textarea name="description" maxLength={2000} rows={2} placeholder="Expliquez le résultat attendu…" /></label>
      </section>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>02 / DÉCLENCHEUR</p>
        <h2>Quand cet événement arrive…</h2>
        <label>Événement métier
          <select name="eventType" defaultValue="invoice.issued" required>
            {events.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className={styles.help}>Le catalogue est allow-listé côté serveur. Un événement n’est exécuté que si son producteur métier est raccordé au moteur.</p>
      </section>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>03 / CONDITION (FACULTATIVE)</p>
        <h2>Filtrer les événements</h2>
        <label>Champ de l’événement
          <input name="conditionField" maxLength={160} placeholder="Ex. payload.currency ou payload.total" />
        </label>
        <div className={styles.grid}>
          <label>Opérateur
            <select name="conditionOperator" defaultValue="eq">
              <option value="exists">Existe</option><option value="eq">Est égal à</option><option value="neq">Est différent de</option>
              <option value="contains">Contient</option><option value="gt">Supérieur à</option><option value="gte">Supérieur ou égal</option>
              <option value="lt">Inférieur à</option><option value="lte">Inférieur ou égal</option><option value="in">Appartient à une liste</option>
            </select>
          </label>
          <label>Valeur
            <input name="conditionValue" maxLength={500} placeholder={'Ex. XOF, 50000 ou ["XOF","EUR"]'} />
          </label>
        </div>
        <p className={styles.help}>Laissez le champ vide pour traiter tous les événements. Les valeurs numériques et les listes JSON sont vérifiées avant l’enregistrement.</p>
      </section>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>04 / ACTION</p>
        <h2>…alors exécuter cette action</h2>
        <label>Type d’action
          <select name="actionType" defaultValue="create_task">
            <option value="create_task">Créer une tâche</option>
            <option value="in_app_notice">Envoyer une notification interne</option>
            <option value="request_approval">Demander une approbation humaine</option>
          </select>
        </label>
        <label>Titre<input name="actionTitle" required minLength={2} maxLength={160} placeholder="Ex. Vérifier la facture émise" /></label>
        <label>Message / description<textarea name="actionDescription" maxLength={1000} rows={3} placeholder="Détails de la tâche, message ou contexte de validation…" /></label>
        <div className={styles.grid}>
          <label>Priorité (pour une tâche)
            <select name="priority" defaultValue="normal"><option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option><option value="urgent">Urgente</option></select>
          </label>
          <label>Destinataire / responsable (facultatif)
            <input name="recipient" maxLength={80} placeholder="Identifiant utilisateur UUID" />
          </label>
        </div>
        <p className={styles.help}>Le destinataire doit être un membre actif de l’organisation. L’approbation est attribuée à un responsable autorisé. Les notifications sont internes à Pactora.</p>
      </section>
      <section className={styles.publish}>
        <label className={styles.checkbox}><input type="checkbox" name="publish" /> <span><strong>Activer immédiatement</strong><small>Sinon, enregistrer la règle en brouillon désactivé.</small></span></label>
        {state.error ? <p className={styles.error} role="alert">{state.error}</p> : null}
        {state.success ? <p className={styles.success} role="status">{state.success}</p> : null}
        <div className={styles.footer}>
          <Link href={"/app/" + organizationId + "/automations"}>Annuler</Link>
          <button type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Enregistrer la règle"}</button>
        </div>
      </section>
    </form>
  );
}
