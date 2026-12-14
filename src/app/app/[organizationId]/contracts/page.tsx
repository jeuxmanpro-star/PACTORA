import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { ContractCreateForm, ContractStatusForm, ObligationStatusForm, ContractEvidenceForm, ContractApprovalRequestForm, ContractApprovalDecisionForm, ContractApprovalCancelForm } from "../contract-forms";

export const dynamic = "force-dynamic";
type ContractRow = {
  id:string; contract_number:string; title:string; counterparty_name:string;
  contract_type:string; status:string; currency:string; value_minor:number|string|null;
  start_date:string|null; end_date:string|null; created_at:string;
};
type ObligationRow = {
  id:string; contract_id:string; title:string; description:string|null;
  obligation_type:string; status:string; due_date:string|null;
  amount_minor:number|string|null; currency:string|null;
};
type EvidenceRow = { id:string; contract_id:string; obligation_id:string|null; evidence_type:string; label:string; reference:string; created_at:string };
type ApprovalRow = { id:string; contract_id:string; requested_by:string; status:string; request_note:string|null; decision_note:string|null; decided_by:string|null; decided_at:string|null; created_at:string };
const statusLabels:Record<string,string>={draft:"Brouillon",active:"Actif",completed:"Terminé",terminated:"Résilié",archived:"Archivé"};
const typeLabels:Record<string,string>={service:"Service",sale:"Vente",purchase:"Achat",employment:"Emploi",partnership:"Partenariat",lease:"Bail",other:"Autre"};
const obligationStatus:Record<string,string>={open:"À faire",in_progress:"En cours",fulfilled:"Réalisée",waived:"Levée",cancelled:"Annulée"};
const obligationType:Record<string,string>={deliverable:"Livrable",payment:"Paiement",milestone:"Jalon",compliance:"Conformité",renewal:"Renouvellement",other:"Autre"};
const approvalLabels:Record<string,string>={pending:"En attente",approved:"Approuvée",rejected:"Refusée",cancelled:"Retirée"};

export default async function ContractsPage({params}:{params:Promise<{organizationId:string}>}) {
  const {organizationId}=await params;
  let supabase; try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser(); if(!auth.user)redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))notFound();
  const {data:organization,error:orgError}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();
  if(orgError||!organization)notFound();
  const [{data:contracts,error:contractsError},{data:obligations,error:obligationsError},{data:evidence,error:evidenceError},{data:approvals,error:approvalsError}]=await Promise.all([
    supabase.from("contracts").select("id,contract_number,title,counterparty_name,contract_type,status,currency,value_minor,start_date,end_date,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100) as unknown as Promise<{data:ContractRow[]|null;error:{message:string}|null}>,
    supabase.from("contract_obligations").select("id,contract_id,title,description,obligation_type,status,due_date,amount_minor,currency").eq("organization_id",organizationId).order("due_date",{ascending:true}) as unknown as Promise<{data:ObligationRow[]|null;error:{message:string}|null}>,
    supabase.from("contract_evidence").select("id,contract_id,obligation_id,evidence_type,label,reference,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}) as unknown as Promise<{data:EvidenceRow[]|null;error:{message:string}|null}>,
    supabase.from("contract_approvals").select("id,contract_id,requested_by,status,request_note,decision_note,decided_by,decided_at,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}) as unknown as Promise<{data:ApprovalRow[]|null;error:{message:string}|null}>,
  ]);
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=[todayParts.find(p=>p.type==="year")?.value,todayParts.find(p=>p.type==="month")?.value,todayParts.find(p=>p.type==="day")?.value].join("-");
  const contractRows=contracts??[], obligationRows=obligations??[], evidenceRows=evidence??[], approvalRows=approvals??[];
  const obligationsByContract=new Map<string,ObligationRow[]>();
  for(const item of obligationRows)obligationsByContract.set(item.contract_id,[...(obligationsByContract.get(item.contract_id)??[]),item]);
  const evidenceByContract=new Map<string,EvidenceRow[]>();
  for(const item of evidenceRows)evidenceByContract.set(item.contract_id,[...(evidenceByContract.get(item.contract_id)??[]),item]);
  const activeCount=contractRows.filter(item=>item.status==="active").length;
  const openCount=obligationRows.filter(item=>["open","in_progress"].includes(item.status)).length;
  const overdueCount=obligationRows.filter(item=>item.due_date&&item.due_date<today&&["open","in_progress"].includes(item.status)).length;
  const approvalByContract=new Map<string,ApprovalRow>();
  for(const item of approvalRows){if(!approvalByContract.has(item.contract_id))approvalByContract.set(item.contract_id,item);}
  const canApprove=["owner","admin"].includes(membership.role);
  const loadError=contractsError??obligationsError??evidenceError??approvalsError;

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="contracts" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content contract-page">
      <section className="workspace-intro"><p className="eyebrow">ENGAGEMENTS / SUIVI DES OBLIGATIONS</p><h1>Contrats & engagements.</h1><p>Centralisez vos accords, échéances, livrables et éléments de preuve dans un registre traçable.</p></section>
      <section className="contract-metrics">
        <article><span>Contrats suivis</span><strong>{contractRows.length}</strong><small>100 derniers au maximum</small></article>
        <article><span>Contrats actifs</span><strong>{activeCount}</strong><small>Engagements en cours</small></article>
        <article><span>Obligations ouvertes</span><strong>{openCount}</strong><small>À faire ou en cours</small></article>
        <article className={overdueCount?"is-warning":""}><span>Échéances dépassées</span><strong>{overdueCount}</strong><small>À traiter en priorité</small></article>
      </section>
      <section className="workspace-section contract-create-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Créer un contrat</h2></div><span>Numérotation automatique</span></div>
        <ContractCreateForm organizationId={organizationId} currency={organization.currency_code} today={today}/>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE CONTRACTUEL</p><h2>Contrats enregistrés</h2></div><span>{contractRows.length} affiché(s)</span></div>
        {loadError?<p className="auth-error">Le registre contractuel n&apos;a pas pu être chargé intégralement.</p>:null}
        {!contractRows.length&&!loadError?<p className="workspace-empty">Aucun contrat enregistré. Créez votre premier engagement ci-dessus.</p>:null}
        <div className="contract-list">
          {contractRows.map(contract=>{
            const items=obligationsByContract.get(contract.id)??[];
            const proofs=evidenceByContract.get(contract.id)??[];
            const approval=approvalByContract.get(contract.id);
            return <article className="contract-card" key={contract.id}>
              <header className="contract-card-header"><div><span className="contract-number">{contract.contract_number}</span><h3>{contract.title}</h3><p>{contract.counterparty_name} · {typeLabels[contract.contract_type]??contract.contract_type}</p></div><span className={"contract-status status-"+contract.status}>{statusLabels[contract.status]??contract.status}</span></header>
              <div className="contract-meta"><span>Début : {contract.start_date??"Non défini"}</span><span>Fin : {contract.end_date??"Non définie"}</span><strong>{contract.value_minor===null?"Valeur non définie":formatMinorAmount(Number(contract.value_minor),contract.currency)}</strong></div>
              <div className="contract-card-actions"><ContractStatusForm organizationId={organizationId} contractId={contract.id} status={contract.status}/></div>
              <section className="contract-approval-panel">
                <div className="contract-subheading"><strong>Approbation interne</strong><span>{approval?approvalLabels[approval.status]??approval.status:"Non soumise"}</span></div>
                {approval?.status==="pending"?<>
                  {approval.request_note?<p className="contract-muted">Note du demandeur : {approval.request_note}</p>:null}
                  {canApprove&&approval.requested_by!==auth.user.id?<ContractApprovalDecisionForm organizationId={organizationId} approvalId={approval.id}/>:<p className="contract-muted">En attente d’un propriétaire ou administrateur différent du demandeur.</p>}
                  {(approval.requested_by===auth.user.id||canApprove)?<ContractApprovalCancelForm organizationId={organizationId} approvalId={approval.id}/>:null}
                </>:null}
                {approval?.status==="approved"||approval?.status==="rejected"?<p className="contract-muted">{approval.status==="approved"?"Approuvée et activée.":"Refusée : le contrat reste en brouillon."}{approval.decision_note?" "+approval.decision_note:""}</p>:null}
                {approval?.status==="cancelled"?<p className="contract-muted">La demande précédente a été retirée.</p>:null}
                {contract.status==="draft"&&approval?.status!=="pending"?<ContractApprovalRequestForm organizationId={organizationId} contractId={contract.id}/>:null}
              </section>
              <div className="contract-obligations"><div className="contract-subheading"><strong>Obligations</strong><span>{items.length} élément(s)</span></div>
                {!items.length?<p className="contract-muted">Aucune obligation enregistrée.</p>:items.map(item=><div className="contract-obligation" key={item.id}><div><strong>{item.title}</strong><span>{obligationType[item.obligation_type]??item.obligation_type} · {obligationStatus[item.status]??item.status}{item.due_date?" · Échéance "+item.due_date:""}</span></div><ObligationStatusForm organizationId={organizationId} obligationId={item.id} status={item.status}/></div>)}
              </div>
              <div className="contract-evidence"><div className="contract-subheading"><strong>Éléments de preuve</strong><span>{proofs.length}</span></div>
                {proofs.map(proof=><div className="contract-proof" key={proof.id}><strong>{proof.label}</strong>{proof.evidence_type==="url"?<a href={proof.reference} target="_blank" rel="noopener noreferrer">{proof.reference} ↗</a>:<span>{proof.reference}</span>}</div>)}
                <ContractEvidenceForm organizationId={organizationId} contractId={contract.id} obligations={items.map(item=>({id:item.id,title:item.title}))}/>
              </div>
            </article>;
          })}
        </div>
      </section>
      <p className="contract-disclaimer">Le registre PACTORA documente le suivi opérationnel. Il ne constitue pas une signature électronique qualifiée ni une validation juridique de l&apos;accord.</p>
    </main>
  </WorkspaceShell>;
}
