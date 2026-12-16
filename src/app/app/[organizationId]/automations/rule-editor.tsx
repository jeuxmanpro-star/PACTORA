"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveAutomationRuleAction } from "./actions";
import styles from "./rule-editor.module.css";

type Member = { user_id: string; display_name: string | null; role: string };
type Condition = { id: number; field: string; operator: string; value: string };
type RuleAction = { id: number; type: "create_task" | "in_app_notice" | "request_approval"; title: string; description: string; priority: string; recipient: string };
type InitialRule = { id?: string; name?: string; description?: string; eventType?: string; enabled?: boolean; conditionJoin?: "and" | "or"; conditionNegate?: boolean; conditions?: Omit<Condition,"id">[]; actions?: Omit<RuleAction,"id">[] };

const initialState: { success?: string; error?: string } = {};
const events = [
  ["invoice.issued", "Facture émise", true], ["quote.issued", "Devis émis", true], ["quote.accepted", "Devis accepté", true],
  ["contact.created", "Contact créé", true], ["contact.updated", "Contact modifié", true], ["contact.archived", "Contact archivé", true],
  ["payment.recorded", "Paiement enregistré", true], ["refund.recorded", "Remboursement enregistré", true],
  ["expense.submitted", "Dépense soumise", false], ["expense.approved", "Dépense approuvée", true], ["expense.rejected", "Dépense rejetée", false],
  ["document.uploaded", "Document téléversé", true], ["document.version_created", "Nouvelle version de document", true],
  ["invoice.overdue", "Facture en retard", true], ["credit_note.issued", "Avoir émis", true],
  ["contract.approval_requested", "Approbation de contrat demandée", true], ["obligation.due_soon", "Échéance contractuelle proche", true],
  ["obligation.overdue", "Obligation en retard", true], ["contract.completed", "Contrat terminé", true],
  ["signature.request_created", "Demande de signature créée", false], ["signature.signer_completed", "Signature terminée", false],
  ["signature.declined", "Signature refusée", false], ["signature.expired", "Demande de signature expirée", false],
  ["verification.created", "Vérification créée", false], ["verification.revoked", "Vérification révoquée", false],
  ["subscription.payment_failed", "Paiement d’abonnement échoué", false], ["usage.threshold_reached", "Seuil d’utilisation atteint", false],
] as const;
const connectedEvents = events.filter((event) => event[2]);
const pendingEvents = events.filter((event) => !event[2]);

export function AutomationRuleEditor({ organizationId, members, initial = {} }: { organizationId: string; members: Member[]; initial?: InitialRule }) {
  const [state, action, pending] = useActionState(saveAutomationRuleAction, initialState);
  const [conditions, setConditions] = useState<Condition[]>((initial.conditions ?? []).map((item,id)=>({...item,id})));
  const [conditionJoin, setConditionJoin] = useState<"and" | "or">(initial.conditionJoin ?? "and");
  const [conditionNegate, setConditionNegate] = useState<boolean>(initial.conditionNegate ?? false);
  const [steps, setSteps] = useState<RuleAction[]>((initial.actions ?? [{type:"create_task",title:"",description:"",priority:"normal",recipient:""}]).map((item,id)=>({...item,id})));
  const nextConditionId = conditions.reduce((max,item)=>Math.max(max,item.id),-1)+1;
  const nextActionId = steps.reduce((max,item)=>Math.max(max,item.id),-1)+1;
  const memberOptions = members.map((member)=>({value:member.user_id,label:(member.display_name || "Membre de l’équipe")+" · "+member.role}));
  const updateCondition = (id:number,patch:Partial<Condition>) => setConditions((rows)=>rows.map((row)=>row.id===id?{...row,...patch}:row));
  const updateStep = (id:number,patch:Partial<RuleAction>) => setSteps((rows)=>rows.map((row)=>row.id===id?{...row,...patch}:row));

  return (
    <form action={action} className={styles.form}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="ruleId" value={initial.id ?? ""} />
      <input type="hidden" name="conditionsJson" value={JSON.stringify(conditions.map(({field,operator,value})=>({field,operator,value})))} />
      <input type="hidden" name="conditionJoin" value={conditionJoin} />
      <input type="hidden" name="conditionNegate" value={conditionNegate ? "true" : "false"} />
      <input type="hidden" name="actionsJson" value={JSON.stringify(steps.map(({type,title,description,priority,recipient})=>({type,title,description,priority,recipient})))} />
      <section className={styles.panel}>
        <p className={styles.eyebrow}>01 / IDENTITÉ</p>
        <h2>Nommer la règle</h2>
        <label>Nom de la règle<input name="name" required minLength={2} maxLength={120} defaultValue={initial.name ?? ""} placeholder="Ex. Prévenir l’équipe à chaque facture émise" /></label>
        <label>Description <span>(facultatif)</span><textarea name="description" maxLength={2000} rows={2} defaultValue={initial.description ?? ""} placeholder="Expliquez le résultat attendu…" /></label>
      </section>

      <section className={styles.panel}>
        <p className={styles.eyebrow}>02 / DÉCLENCHEUR</p>
        <h2>Quand cet événement arrive…</h2>
        <label>Événement métier
          <select name="eventType" defaultValue={initial.eventType ?? "invoice.issued"} required>
            <optgroup label="Producteurs actifs — disponibles">
              {connectedEvents.map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </optgroup>
            <optgroup label="Catalogue — producteurs à raccorder">
              {pendingEvents.map(([value,label])=><option key={value} value={value} disabled>{label} · bientôt</option>)}
            </optgroup>
          </select>
        </label>
        <p className={styles.help}>Les événements actifs sont émis par les opérations métier et enregistrés dans l’outbox dans la même transaction. Les événements grisés sont catalogués, mais leur producteur n’est pas encore raccordé.</p>
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>03 / CONDITIONS</p><h2>Filtrer les événements</h2></div><button type="button" className={styles.secondaryButton} disabled={conditions.length>=20} onClick={()=>setConditions((rows)=>[...rows,{id:nextConditionId,field:"",operator:"eq",value:""}])}>+ Ajouter une condition</button></div>
        <label className={styles.checkbox}><input type="checkbox" checked={conditionNegate} onChange={(event)=>setConditionNegate(event.target.checked)} /> <span><strong>Inverser le résultat du groupe (NON)</strong><small>La règle correspond lorsque le groupe ET/OU ne correspond pas.</small></span></label>
        {conditions.length>1?<label>Combiner les conditions<select value={conditionJoin} onChange={(event)=>setConditionJoin(event.target.value as "and" | "or")}><option value="and">Toutes les conditions doivent être vraies (ET)</option><option value="or">Au moins une condition doit être vraie (OU)</option></select></label>:null}
        {!conditions.length?<p className={styles.empty}>Aucune condition : chaque événement correspondant au déclencheur sera traité.</p>:null}
        {conditions.map((condition,index)=><article className={styles.builderCard} key={condition.id}>
          <div className={styles.builderTop}><strong>Condition {index+1}</strong><button type="button" className={styles.removeButton} onClick={()=>setConditions((rows)=>rows.filter((row)=>row.id!==condition.id))}>Supprimer</button></div>
          <label>Champ de l’événement<input value={condition.field} maxLength={160} onChange={(event)=>updateCondition(condition.id,{field:event.target.value})} placeholder="Ex. payload.currency ou payload.total" /></label>
          <div className={styles.grid}>
            <label>Opérateur<select value={condition.operator} onChange={(event)=>updateCondition(condition.id,{operator:event.target.value})}>
              <option value="exists">Existe</option><option value="eq">Est égal à</option><option value="neq">Est différent de</option><option value="contains">Contient</option><option value="gt">Supérieur à</option><option value="gte">Supérieur ou égal</option><option value="lt">Inférieur à</option><option value="lte">Inférieur ou égal</option><option value="in">Appartient à une liste</option>
            </select></label>
            {condition.operator!=="exists"?<label>Valeur<input value={condition.value} maxLength={500} onChange={(event)=>updateCondition(condition.id,{value:event.target.value})} placeholder={condition.operator==="in"?'["XOF","EUR"]':"Valeur attendue"} /></label>:<p className={styles.help}>Aucune valeur nécessaire pour cet opérateur.</p>}
          </div>
        </article>)}
        <p className={styles.help}>Maximum : 20 conditions. Choisissez ET pour exiger toutes les conditions, OU pour accepter dès qu’une condition correspond, et NON pour inverser le résultat du groupe. Pour « appartient à une liste », utilisez un tableau JSON.</p>
      </section>

      <section className={styles.panel}>
        <div className={styles.sectionHeading}><div><p className={styles.eyebrow}>04 / ACTIONS ORDONNÉES</p><h2>…alors exécuter ces actions</h2></div><button type="button" className={styles.secondaryButton} disabled={steps.length>=10} onClick={()=>setSteps((rows)=>[...rows,{id:nextActionId,type:"create_task",title:"",description:"",priority:"normal",recipient:""}])}>+ Ajouter une action</button></div>
        {steps.map((step,index)=><article className={styles.builderCard} key={step.id}>
          <div className={styles.builderTop}><strong>Étape {index+1}</strong>{steps.length>1?<button type="button" className={styles.removeButton} onClick={()=>setSteps((rows)=>rows.filter((row)=>row.id!==step.id))}>Supprimer</button>:null}</div>
          <label>Type d’action<select value={step.type} onChange={(event)=>updateStep(step.id,{type:event.target.value as RuleAction["type"],recipient:""})}>
            <option value="create_task">Créer une tâche</option><option value="in_app_notice">Envoyer une notification interne</option><option value="request_approval">Demander une approbation humaine</option>
          </select></label>
          <label>Titre<input value={step.title} required minLength={2} maxLength={160} onChange={(event)=>updateStep(step.id,{title:event.target.value})} placeholder="Ex. Vérifier la facture émise" /></label>
          <label>{step.type==="in_app_notice"?"Message de notification":"Description"}<textarea value={step.description} maxLength={1000} rows={2} onChange={(event)=>updateStep(step.id,{description:event.target.value})} placeholder="Contexte et instructions…" /></label>
          {step.type==="create_task"?<div className={styles.grid}>
            <label>Priorité<select value={step.priority} onChange={(event)=>updateStep(step.id,{priority:event.target.value})}><option value="low">Basse</option><option value="normal">Normale</option><option value="high">Haute</option><option value="urgent">Urgente</option></select></label>
            <label>Assigner à<select value={step.recipient} onChange={(event)=>updateStep(step.id,{recipient:event.target.value})}><option value="">Responsable créateur de la règle</option>{memberOptions.map((member)=><option key={member.value} value={member.value}>{member.label}</option>)}</select></label>
          </div>:<label>{step.type==="request_approval"?"Responsable chargé de l’approbation":"Destinataire de la notification"}
            <select value={step.recipient} onChange={(event)=>updateStep(step.id,{recipient:event.target.value})}>
              <option value="">{step.type==="request_approval"?"Tous les responsables autorisés":"Responsable créateur de la règle"}</option>
              {memberOptions.filter((member)=>step.type!=="request_approval" || ["owner","admin","manager"].some((role)=>member.label.endsWith("· "+role))).map((member)=><option key={member.value} value={member.value}>{member.label}</option>)}
            </select>
          </label>}
        </article>)}
        <p className={styles.help}>Les actions sont exécutées dans l’ordre défini. Maximum : 10 actions. Les membres proposés sont actifs dans cette organisation. Les notifications restent internes à Pactora.</p>
      </section>

      <section className={styles.publish}>
        <label className={styles.checkbox}><input type="checkbox" name="publish" defaultChecked={initial.enabled ?? false} /> <span><strong>Activer cette version immédiatement</strong><small>Sinon, la règle reste désactivée jusqu’à une publication ultérieure.</small></span></label>
        {state.error?<p className={styles.error} role="alert">{state.error}</p>:null}
        {state.success?<p className={styles.success} role="status">{state.success}</p>:null}
        <div className={styles.footer}><Link href={"/app/"+organizationId+"/automations"}>Annuler</Link><button type="submit" disabled={pending}>{pending?"Enregistrement…":initial.id?"Enregistrer une nouvelle version":"Enregistrer la règle"}</button></div>
      </section>
    </form>
  );
}
