"use client";

import { useActionState, useState } from "react";
import { createContractAction, changeContractStatusAction, changeContractObligationStatusAction, addContractEvidenceAction, requestContractApprovalAction, decideContractApprovalAction, cancelContractApprovalAction } from "./contract-actions";

export function ContractCreateForm({ organizationId, currency, today }: { organizationId: string; currency: string; today: string }) {
  const [state, action, pending] = useActionState(createContractAction, {});
  return <form action={action} className="contract-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="currency" value={currency}/>
    <div className="contract-form-grid">
      <label>Nom du contrat<input name="title" required minLength={2} maxLength={180} placeholder="Ex. Contrat de maintenance annuelle"/></label>
      <label>Contrepartie<input name="counterpartyName" required minLength={2} maxLength={180} placeholder="Entreprise ou personne concernée"/></label>
      <label>Type<select name="contractType" defaultValue="service"><option value="service">Prestation de service</option><option value="sale">Vente</option><option value="purchase">Achat</option><option value="employment">Emploi</option><option value="partnership">Partenariat</option><option value="lease">Location / bail</option><option value="other">Autre</option></select></label>
      <label>Valeur estimée ({currency})<input name="value" inputMode="decimal" placeholder={currency === "XOF" ? "Ex. 250000" : "Ex. 2500,00"}/></label>
      <label>Date de début<input name="startDate" type="date" defaultValue={today}/></label>
      <label>Date de fin<input name="endDate" type="date"/></label>
    </div>
    <div className="contract-form-subheading"><strong>Première obligation (facultatif)</strong><span>Ajoutez une échéance ou un livrable à suivre.</span></div>
    <div className="contract-form-grid">
      <label>Obligation<input name="obligationTitle" maxLength={180} placeholder="Ex. Effectuer la première visite"/></label>
      <label>Date d&apos;échéance<input name="obligationDueDate" type="date"/></label>
    </div>
    <label>Notes internes<textarea name="notes" rows={3} maxLength={5000} placeholder="Conditions, contexte et remarques internes."/></label>
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
    <button className="contract-submit" type="submit" disabled={pending}>{pending ? "Enregistrement…" : "Créer le contrat"}</button>
  </form>;
}

const contractStatuses: Record<string, { label: string; next: string[] }> = {
  draft: { label: "Brouillon", next: ["archived"] }, active: { label: "Actif", next: ["completed","terminated","archived"] },
  completed: { label: "Terminé", next: [] }, terminated: { label: "Résilié", next: [] }, archived: { label: "Archivé", next: [] },
};
export function ContractStatusForm({ organizationId, contractId, status }: { organizationId: string; contractId: string; status: string }) {
  const next = contractStatuses[status]?.next ?? [];
  const [state, action, pending] = useActionState(changeContractStatusAction, {});
  if (!next.length) return null;
  return <form action={action} className="contract-inline-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="contractId" value={contractId}/>
    <select name="status" aria-label="Nouvel état du contrat">{next.map(value=><option key={value} value={value}>{contractStatuses[value]?.label ?? value}</option>)}</select>
    <button type="submit" disabled={pending}>{pending ? "Mise à jour…" : "Mettre à jour"}</button>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.success && <p className="auth-success" role="status">{state.success}</p>}
  </form>;
}
export function ObligationStatusForm({ organizationId, obligationId, status }: { organizationId: string; obligationId: string; status: string }) {
  const [state, action, pending] = useActionState(changeContractObligationStatusAction, {});
  if (["fulfilled","waived","cancelled"].includes(status)) return null;
  return <form action={action} className="contract-inline-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="obligationId" value={obligationId}/>
    <select name="status" defaultValue={status} aria-label="État de l'obligation"><option value="open">À faire</option><option value="in_progress">En cours</option><option value="fulfilled">Réalisée</option><option value="waived">Levée</option><option value="cancelled">Annulée</option></select>
    <button type="submit" disabled={pending}>{pending ? "Application…" : "Appliquer"}</button>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.success && <p className="auth-success" role="status">{state.success}</p>}
  </form>;
}
export function ContractEvidenceForm({ organizationId, contractId, obligations, documents }: { organizationId: string; contractId: string; obligations: {id:string;title:string}[]; documents: {id:string;title:string}[] }) {
  const [state, action, pending] = useActionState(addContractEvidenceAction, {});
  const [evidenceType, setEvidenceType] = useState<"note" | "url" | "document_reference">("note");
  return <form action={action} className="contract-evidence-form">
    <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="contractId" value={contractId}/>
    <label>Type<select name="evidenceType" value={evidenceType} onChange={event=>setEvidenceType(event.target.value as "note" | "url" | "document_reference")}><option value="note">Note</option><option value="url">Lien externe</option><option value="document_reference">Document du coffre privé</option></select></label>
    <label>Obligation liée<select name="obligationId" defaultValue=""><option value="">Contrat entier</option>{obligations.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
    <label>Intitulé<input name="label" required minLength={2} maxLength={180} placeholder="Ex. Rapport de livraison"/></label>
    {evidenceType === "document_reference" ? <label>Document privé<select name="documentId" required defaultValue=""><option value="">Sélectionner un document actif</option>{documents.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label> : <label>{evidenceType === "url" ? "Lien HTTPS/HTTP" : "Contenu de la note"}<textarea name="reference" required maxLength={2048} rows={2} placeholder={evidenceType === "url" ? "https://…" : "Décrivez l’élément de preuve."}/></label>}
    {evidenceType === "document_reference" && documents.length === 0 ? <p className="contract-muted">Aucun document actif disponible dans le coffre de cette organisation.</p> : null}
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}{state.success && <p className="auth-success" role="status">{state.success}</p>}
    <button type="submit" disabled={pending || (evidenceType === "document_reference" && documents.length === 0)}>{pending ? "Ajout…" : "Ajouter la preuve"}</button>
  </form>;
}


export function ContractApprovalRequestForm({ organizationId, contractId }: { organizationId: string; contractId: string }) {
  const [state, action, pending] = useActionState(requestContractApprovalAction, {});
  return <form action={action} className="contract-approval-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="contractId" value={contractId}/>
    <label>Note au décideur (facultatif)<textarea name="requestNote" rows={2} maxLength={2000} placeholder="Points à vérifier avant activation."/></label>
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
    <button type="submit" disabled={pending}>{pending ? "Transmission…" : "Soumettre à approbation"}</button>
  </form>;
}

export function ContractApprovalDecisionForm({ organizationId, approvalId }: { organizationId: string; approvalId: string }) {
  const [state, action, pending] = useActionState(decideContractApprovalAction, {});
  return <form action={action} className="contract-approval-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="approvalId" value={approvalId}/>
    <label>Commentaire de décision (facultatif)<textarea name="decisionNote" rows={2} maxLength={2000} placeholder="Motif ou observations du décideur."/></label>
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
    <div className="contract-approval-actions">
      <button type="submit" name="decision" value="approved" disabled={pending}>Approuver et activer</button>
      <button type="submit" name="decision" value="rejected" disabled={pending}>Refuser</button>
    </div>
  </form>;
}

export function ContractApprovalCancelForm({ organizationId, approvalId }: { organizationId: string; approvalId: string }) {
  const [state, action, pending] = useActionState(cancelContractApprovalAction, {});
  return <form action={action} className="contract-inline-form">
    <input type="hidden" name="organizationId" value={organizationId}/>
    <input type="hidden" name="approvalId" value={approvalId}/>
    {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
    {state.success ? <p className="auth-success" role="status">{state.success}</p> : null}
    <button type="submit" disabled={pending}>{pending ? "Retrait…" : "Retirer la demande"}</button>
  </form>;
}
