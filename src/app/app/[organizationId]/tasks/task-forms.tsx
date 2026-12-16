"use client";

import { useActionState } from "react";
import { getTaskStatusChoices } from "@/lib/organization-task";
import styles from "./tasks.module.css";
import {
  addOrganizationTaskCommentAction,
  createOrganizationTaskAction,
  reassignOrganizationTaskAction,
  updateOrganizationTaskStatusAction,
} from "./actions";

type ActionState = { success?: string; error?: string };
type Member = { user_id: string; display_name: string | null; role: string };
type LinkedOption = { id: string; label: string };
type LinkedRecords = { documents: LinkedOption[]; salesDocuments: LinkedOption[]; contracts: LinkedOption[]; obligations: LinkedOption[]; contacts: LinkedOption[] };

const initialState: ActionState = {};

export function TaskCreateForm({ organizationId, timezone, members, linkedRecords }: {
  organizationId: string; timezone: string; members: Member[]; linkedRecords: LinkedRecords;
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
      <label>Échéance locale · {timezone}<input type="datetime-local" name="dueLocal"/><small>La date saisie est interprétée dans le fuseau de cette organisation.</small></label>
    </div>
    <label>Dossier associé (facultatif)
      <select name="linkedRecord" defaultValue="">
        <option value="">Aucun dossier associé</option>
        {linkedRecords.documents.length?<optgroup label="Documents">{linkedRecords.documents.map(item=><option key={item.id} value={"document:"+item.id}>{item.label}</option>)}</optgroup>:null}
        {linkedRecords.salesDocuments.length?<optgroup label="Devis, factures et avoirs">{linkedRecords.salesDocuments.map(item=><option key={item.id} value={"sales_document:"+item.id}>{item.label}</option>)}</optgroup>:null}
        {linkedRecords.contracts.length?<optgroup label="Contrats">{linkedRecords.contracts.map(item=><option key={item.id} value={"contract:"+item.id}>{item.label}</option>)}</optgroup>:null}
        {linkedRecords.obligations.length?<optgroup label="Obligations">{linkedRecords.obligations.map(item=><option key={item.id} value={"obligation:"+item.id}>{item.label}</option>)}</optgroup>:null}
        {linkedRecords.contacts.length?<optgroup label="Contacts">{linkedRecords.contacts.map(item=><option key={item.id} value={"contact:"+item.id}>{item.label}</option>)}</optgroup>:null}
      </select>
      <small>Associez cette tâche à un document, un contrat, une obligation ou un contact de cette organisation.</small>
    </label>
    {state.error?<p className="task-form-feedback is-error" role="alert">{state.error}</p>:null}
    {state.success?<p className="task-form-feedback" role="status">{state.success}</p>:null}
    <button type="submit" disabled={pending || !members.length}>{pending?"Création…":"Créer et attribuer la tâche"}</button>
  </form>;
}

export function TaskStatusForm({ organizationId, taskId, status, canReopen }: {
  organizationId: string; taskId: string; status: string; canReopen: boolean;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(updateOrganizationTaskStatusAction, initialState);
  const options = getTaskStatusChoices(status as "open" | "in_progress" | "blocked" | "completed" | "cancelled", canReopen);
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


export function TaskCommentForm({ organizationId, taskId }: {
  organizationId: string; taskId: string;
}) {
  const [state, action, pending] = useActionState<ActionState, FormData>(addOrganizationTaskCommentAction, initialState);
  return <form action={action} className={styles.commentForm}>
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="taskId" value={taskId}/>
    <label className="sr-only" htmlFor={"task-comment-"+taskId}>Ajouter un commentaire</label>
    <textarea id={"task-comment-"+taskId} name="body" required minLength={1} maxLength={2000} rows={2} placeholder="Ajouter un commentaire ou préciser l’avancement…"/>
    <button type="submit" disabled={pending}>{pending?"Publication…":"Commenter"}</button>
    {state.error?<span className="task-form-feedback is-error" role="alert">{state.error}</span>:null}
    {state.success?<span className="task-form-feedback" role="status">{state.success}</span>:null}
  </form>;
}
