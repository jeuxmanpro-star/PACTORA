"use client";
import {useActionState} from "react";
import {refreshInstitutionalTrustAction} from "./trust-actions";
const labels:Record<string,string>={draft:"Brouillon",incomplete:"Dossier incomplet",in_review:"Examen des pièces",needs_information:"Informations requises",evidence_accepted:"Pièces acceptées",provider_pending:"Contrôle externe en attente",verified:"Identité vérifiée",rejected:"Dossier refusé",expired:"Pièces expirées"};
type A={assessment_status:string;completeness_percent:number;evidence_total:number;evidence_accepted:number;provider_decision:string|null;blockers:Array<{code:string;message:string}>;assessment_sha256:string;assessed_at:string};
export function InstitutionalTrustEngine({organizationId,assessment}:{organizationId:string;assessment:A|null}){
 const [state,action,pending]=useActionState(refreshInstitutionalTrustAction,{});
 const r=state.result??{};const status=String(r.status??assessment?.assessment_status??"Non évalué");
 const blockers=(r.blockers??assessment?.blockers??[]) as A["blockers"];
 const progress=Number(r.completeness_percent??assessment?.completeness_percent??0);
 const evidence=r.evidence as {total:number;accepted:number}|undefined;
 const provider=r.provider as {decision:string}|undefined;
 const digest=String(r.assessment_sha256??assessment?.assessment_sha256??"");
 const when=String(r.assessed_at??assessment?.assessed_at??"");
 return <section className="workspace-section" style={{marginBottom:"1.5rem"}}>
 <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA / TRUST ENGINE</p><h2>État de préparation institutionnelle</h2></div><span className="document-status">{labels[status]??status}</span></div>
 <p>Évaluation de cohérence entre les informations déclarées, les pièces déposées et la dernière décision externe authentifiée.</p>
 <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:"1rem",margin:"1rem 0"}}>
 <div className="team-governance-note"><strong>{progress}%</strong><p>Profil complété</p></div>
 <div className="team-governance-note"><strong>{evidence?.accepted??assessment?.evidence_accepted??0}/{evidence?.total??assessment?.evidence_total??0}</strong><p>Pièces acceptées</p></div>
 <div className="team-governance-note"><strong>{provider?.decision??assessment?.provider_decision??"Aucune"}</strong><p>Décision externe</p></div></div>
 <form action={action}><input type="hidden" name="organizationId" value={organizationId}/><button className="primary-button" type="submit" disabled={pending}>{pending?"Évaluation en cours…":"Actualiser l’évaluation de confiance"}</button></form>
 {state.error?<p className="auth-error" role="alert">{state.error}</p>:null}
 {blockers.length?<div style={{marginTop:"1rem"}}><h3>Points à traiter</h3><ol className="verification-steps">{blockers.map((b,i)=><li key={b.code+"-"+i}><strong>{b.message}</strong></li>)}</ol></div>:null}
 {digest?<p className="field-hint">Instantané SHA-256 : <code>{digest}</code>{when?" · "+new Date(when).toLocaleString("fr-FR"):""}</p>:<p className="field-hint">Aucune évaluation enregistrée. Actualisez pour créer un instantané immuable.</p>}
 <p className="field-hint">Cette évaluation mesure la complétude opérationnelle. Elle ne consulte aucun registre public et une pièce acceptée ne suffit jamais à déclarer l’organisation vérifiée.</p>
 </section>;
}
