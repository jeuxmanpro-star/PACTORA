"use client";

import { useActionState } from "react";
import { createAutomationRuleAction } from "./actions";

type EventChoice = { event_type: string; description: string };
type Member = { user_id: string; display_name: string | null; role: string };
type State = { success?: string; error?: string };
const initialState: State = {};

export function AutomationRuleForm({ organizationId, events, members }: {
  organizationId: string; events: EventChoice[]; members: Member[];
}) {
  const [state, action, pending] = useActionState<State, FormData>(createAutomationRuleAction, initialState);
  return <form action={action} className="automation-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <div className="automation-form-grid">
      <label>Nom de la règle<input name="name" required minLength={2} maxLength={120} placeholder="Ex. Suivi automatique des factures"/></label>
      <label>Événement déclencheur<select name="eventType" required defaultValue=""><option value="" disabled>Choisir un événement</option>{events.map(event=><option key={event.event_type} value={event.event_type}>{event.event_type} — {event.description}</option>)}</select></label>
    </div>
    <label>Description<textarea name="description" rows={2} maxLength={2000} placeholder="Pourquoi cette automatisation existe-t-elle ?"/></label>

    <div className="automation-builder-block">
      <div><span className="automation-step">01</span><div><strong>Condition facultative</strong><small>La règle peut s’exécuter à chaque événement ou seulement lorsque le critère correspond.</small></div></div>
      <div className="automation-form-grid automation-condition-grid">
        <label>Mode<select name="conditionMode" defaultValue="none"><option value="none">Toujours correspondre</option><option value="match">Ajouter un critère</option></select></label>
        <label>Champ<select name="conditionField" defaultValue="payload.currency"><option value="payload.currency">Devise du document</option><option value="payload.document_type">Type de document</option><option value="payload.document_number">Numéro de document</option></select></label>
        <label>Opérateur<select name="conditionOperator" defaultValue="eq"><option value="eq">Est égal à</option><option value="neq">Est différent de</option><option value="contains">Contient</option></select></label>
        <label>Valeur<input name="conditionValue" maxLength={160} placeholder="Ex. XOF"/></label>
      </div>
    </div>

    <div className="automation-builder-block">
      <div><span className="automation-step">02</span><div><strong>Action à exécuter</strong><small>Une première action peut créer une tâche ou envoyer une notification interne.</small></div></div>
      <div className="automation-form-grid">
        <label>Type d’action<select name="actionType" defaultValue="create_task"><option value="create_task">Créer une tâche</option><option value="in_app_notice">Envoyer une notification interne</option></select></label>
        <label>Titre de l’action<input name="actionTitle" required minLength={2} maxLength={140} placeholder="Ex. Relancer le client"/></label>
        <label>Membre destinataire<select name="assigneeId" defaultValue=""><option value="">Responsable de la règle (par défaut)</option>{members.map(member=><option key={member.user_id} value={member.user_id}>{member.display_name || "Membre"} · {member.role}</option>)}</select></label>
        <label>Priorité de la tâche<select name="priority" defaultValue="normal"><option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option><option value="urgent">Urgente</option></select></label>
      </div>
      <label>Description de la tâche / corps de notification<textarea name="actionDetails" rows={3} maxLength={500} placeholder="Précisez le contexte ou le message à transmettre."/></label>
    </div>
    {state.error?<p className="automation-feedback is-error" role="alert">{state.error}</p>:null}
    {state.success?<p className="automation-feedback" role="status">{state.success}</p>:null}
    <button className="automation-primary-button" type="submit" disabled={pending || !events.length}>{pending?"Publication…":"Créer et activer la règle"}</button>
  </form>;
}
