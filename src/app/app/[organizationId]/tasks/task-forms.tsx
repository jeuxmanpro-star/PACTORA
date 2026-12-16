"use client";

import { useActionState } from "react";
import {
  createOrganizationTaskAction,
  reassignOrganizationTaskAction,
  updateOrganizationTaskStatusAction,
} from "./actions";

type ActionState = { success?: string; error?: string };
type Member = { user_id: string; display_name: string | null; role: string };

const initialState: ActionState = {};

export function TaskCreateForm({ organizationId, timezone, members }: {
  organizationId: string; timezone: string; members: Member[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createOrganizationTaskAction, initialState);
  return <form action={action} className="task-create-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="timezone" value={timezone}/>
    <label>Titre de la tâche<input name="title" required minLength={2} maxLength={160} placeholder="Ex. Relancer le client pour le devis"/></label>
    <label>Description<textarea name="description" maxLength={4000} rows={3} placeholder="Contexte, résultat attendu, consignes…"/></label>
    <div className="task-form-grid">
      <label>Responsable<select name="assigneeId" required defaultValue=""><option value="" disabled>Choisir un membre actif</option>{members.map(member=><option key={member.user_id} value={member.user_id}>{member.display_name || "Membre"} · {member.role}</option>)}</select></label>
      <label>Priorité<select name="priority" defaultValue="normal"><option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option><option value="urgent">Urgente</option></select></label>
      <label>Échéance locale<input type="datetime-local" name="dueLocal"/></label>
    </div>
    {state.error?<p className="task-form-feedback is-error" role="alert">{state.error}</p>:null}
    {state.success?<p className="task-form-feedback" role="status">{state.success}</p>:null}
    <button type="submit" disabled={pending || !members.length}>{pending?"Création…":"Créer et attribuer la tâche"}</button>
  </form>;
}

export function TaskStatusForm({ organizationId, taskId, status, canReopen }: {
  organizationId: string; taskId: string; status: string; canReopen: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateOrganizationTaskStatusAction, initialState);
  const options = status === "completed" ? (canReopen ? [{value:"open",label:"Rouvrir"}] : [])
    : status === "cancelled" ? []
    : [
      ...(status !== "open" ? [{value:"open",label:"À faire"}] : []),
      ...(status !== "in_progress" ? [{value:"in_progress",label:"En cours"}] : []),
      ...(status !== "blocked" ? [{value:"blocked",label:"Bloquée"}] : []),
      {value:"completed",label:"Terminer"},
      {value:"cancelled",label:"Annuler"},
    ];
  if (!options.length) return <span className="task-terminal-label">{status==="completed"?"Terminée":"Annulée"}</span>;
  return <form action={action} className="task-status-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="taskId" value={taskId}/>
    <select name="status" defaultValue={options[0].value} aria-label="Nouvel état de la tâche">{options.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select>
    <button type="submit" disabled={pending}>{pending?"…":"Appliquer"}</button>
    {state.error?<span className="task-form-feedback is-error" role="alert">{state.error}</span>:null}
    {state.success?<span className="task-form-feedback" role="status">{state.success}</span>:null}
  </form>;
}

export function TaskReassignForm({ organizationId, taskId, assigneeId, members }: {
  organizationId: string; taskId: string; assigneeId: string; members: Member[];
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reassignOrganizationTaskAction, initialState);
  return <form action={action} className="task-reassign-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="taskId" value={taskId}/>
    <label>Responsable<select name="assigneeId" defaultValue={assigneeId}>{members.map(member=><option key={member.user_id} value={member.user_id}>{member.display_name || "Membre"}</option>)}</select></label>
    <button type="submit" disabled={pending}>{pending?"…":"Réattribuer"}</button>
    {state.error?<span className="task-form-feedback is-error" role="alert">{state.error}</span>:null}
    {state.success?<span className="task-form-feedback" role="status">{state.success}</span>:null}
  </form>;
}
