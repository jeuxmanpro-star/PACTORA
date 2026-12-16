import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getObligationDueState, obligationDueLabel } from "@/lib/contract-dates";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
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
  amount_minor:number|string|null; currency:string|null; responsible_user_id:string|null;
};
type EvidenceRow = { id:string; contract_id:string; obligation_id:string|null; evidence_type:string; label:string; reference:string; document_id:string|null; created_at:string };
type ContractDocumentRow = { id:string; title:string };
type ApprovalRow = { id:string; contract_id:string; requested_by:string; status:string; request_note:string|null; decision_note:string|null; decided_by:string|null; decided_at:string|null; created_at:string };
type PriorityObligationRow = { as_of_date:string; obligation_id:string; contract_id:string; contract_number:string; contract_title:string; obligation_title:string; obligation_type:string; status:string; due_date:string };
const statusLabels:Record<string,string>={draft:"Brouillon",active:"Actif",completed:"Terminé",terminated:"Résilié",archived:"Archivé"};
const typeLabels:Record<string,string>={service:"Service",sale:"Vente",purchase:"Achat",employment:"Emploi",partnership:"Partenariat",lease:"Bail",other:"Autre"};
const obligationStatus:Record<string,string>={open:"À faire",in_progress:"En cours",fulfilled:"Réalisée",waived:"Levée",cancelled:"Annulée"};
const obligationType:Record<string,string>={deliverable:"Livrable",payment:"Paiement",milestone:"Jalon",compliance:"Conformité",renewal:"Renouvellement",other:"Autre"};
const approvalLabels:Record<string,string>={pending:"En attente",approved:"Approuvée",rejected:"Refusée",cancelled:"Retirée"};
const CONTRACT_PAGE_SIZE=50;
function parseContractPage(value:string|undefined){const parsed=Number(value);return Number.isSafeInteger(parsed)&&parsed>0?Math.min(parsed,100000):1;}

export default async function ContractsPage({params,searchParams}:{params:Promise<{organizationId:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const {organizationId}=await params;
  const query=await searchParams;
  const currentPage=parseContractPage(typeof query.page==="string"?query.page:undefined);
  const contractFrom=(currentPage-1)*CONTRACT_PAGE_SIZE;
  let supabase; try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
  const {data:auth}=await supabase.auth.getUser(); if(!auth.user)redirect("/auth/sign-in");
  const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
  if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))notFound();
  const {data:organization,error:orgError}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();
  if(orgError||!organization)notFound();
  const [{data:contracts,count:contractsResultCount,error:contractsError},{data:obligations,error:obligationsError},{data:evidence,error:evidenceError},{data:approvals,error:approvalsError},{data:documents,error:documentsError},{data:documentVersions,error:documentVersionsError},{data:summaryData,error:summaryError},{data:priorityData,error:priorityError}]=await Promise.all([
    supabase.from("contracts").select("id,contract_number,title,counterparty_name,owner_user_id,contract_type,status,currency,value_minor,start_date,end_date,created_at",{count:"exact"}).eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(contractFrom,contractFrom+CONTRACT_PAGE_SIZE-1) as unknown as Promise<{data:ContractRow[]|null;count:number|null;error:{message:string}|null}>,
    supabase.from("contract_obligations").select("id,contract_id,title,description,obligation_type,status,due_date,amount_minor,currency,responsible_user_id").eq("organization_id",organizationId).order("due_date",{ascending:true}).limit(1000) as unknown as Promise<{data:ObligationRow[]|null;error:{message:string}|null}>,
    supabase.from("contract_evidence").select("id,contract_id,obligation_id,evidence_type,label,reference,document_id,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(1000) as unknown as Promise<{data:EvidenceRow[]|null;error:{message:string}|null}>,
    supabase.from("contract_approvals").select("id,contract_id,requested_by,status,request_note,decision_note,decided_by,decided_at,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(500) as unknown as Promise<{data:ApprovalRow[]|null;error:{message:string}|null}>,
    supabase.from("documents").select("id,title").eq("organization_id",organizationId).eq("status","active").is("archived_at",null).order("updated_at",{ascending:false}).limit(100) as unknown as Promise<{data:ContractDocumentRow[]|null;error:{message:string}|null}>,
    supabase.from("document_versions").select("document_id").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(2000) as unknown as Promise<{data:{document_id:string}[]|null;error:{message:string}|null}>,
    supabase.rpc("get_contract_register_summary",{target_organization_id:organizationId}) as unknown as Promise<{data:{as_of_date:string;total_contracts:number|string;active_contracts:number|string;open_obligations:number|string;due_soon_obligations:number|string;overdue_obligations:number|string}[]|null;error:{message:string}|null}>,
    supabase.rpc("get_contract_priority_obligations",{target_organization_id:organizationId}) as unknown as Promise<{data:PriorityObligationRow[]|null;error:{message:string}|null}>,
  ]);
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=summaryData?.[0]?.as_of_date??[todayParts.find(p=>p.type==="year")?.value,todayParts.find(p=>p.type==="month")?.value,todayParts.find(p=>p.type==="day")?.value].join("-");
  const contractsCount=contractsResultCount??0;
  const contractRows=contracts??[], obligationRows=obligations??[], evidenceRows=evidence??[], approvalRows=approvals??[];
  const versionedDocumentIds=new Set((documentVersions??[]).map(item=>item.document_id));
  const documentRows=(documents??[]).filter(item=>versionedDocumentIds.has(item.id));
  const obligationsByContract=new Map<string,ObligationRow[]>();
  for(const item of obligationRows)obligationsByContract.set(item.contract_id,[...(obligationsByContract.get(item.contract_id)??[]),item]);
  const evidenceByContract=new Map<string,EvidenceRow[]>();
  for(const item of evidenceRows)evidenceByContract.set(item.contract_id,[...(evidenceByContract.get(item.contract_id)??[]),item]);
  const summary=summaryData?.[0];
  const activeCount=Number(summary?.active_contracts??0);
  const openCount=Number(summary?.open_obligations??0);
  const totalContractCount=Number(summary?.total_contracts??0);
  const overdueCount=Number(summary?.overdue_obligations??0);
  const dueSoonCount=Number(summary?.due_soon_obligations??0);
  const priorityObligations=(priorityData??[]) as PriorityObligationRow[];
  const approvalByContract=new Map<string,ApprovalRow>();
  for(const item of approvalRows){if(!approvalByContract.has(item.contract_id))approvalByContract.set(item.contract_id,item);}
  const canApprove=["owner","admin"].includes(membership.role);
  const loadError=contractsError??obligationsError??evidenceError??approvalsError??documentsError??documentVersionsError??summaryError??priorityError;
  const scopeWarnings=[
    contractRows.length===CONTRACT_PAGE_SIZE?"Cette page affiche au maximum 50 contrats.":null,
    obligationRows.length===1000?"Les obligations sont limitées aux 1 000 échéances les plus proches.":null,
    evidenceRows.length===1000?"Les preuves sont limitées aux 1 000 plus récentes.":null,
    approvalRows.length===500?"Les demandes d’approbation sont limitées aux 500 plus récentes.":null,
    (documents??[]).length===100?"La sélection de documents est limitée aux 100 plus récemment modifiés.":null,
    (documentVersions??[]).length===2000?"La vérification des versions est limitée aux 2 000 versions les plus récentes.":null,
  ].filter((item):item is string=>Boolean(item));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="contracts" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content contract-page">
      <section className="workspace-intro contract-hero" data-glass-host><GlassLayer material="clear" blur={0.16} tint={0.12}/><div className="contract-hero-copy"><p className="eyebrow">PACTORA / CONTRACT INTELLIGENCE</p><h1>Vos engagements,<br/><span>en parfaite maîtrise.</span></h1><p>Un espace de confiance pour piloter vos accords, suivre les obligations et conserver chaque preuve au même endroit.</p><div className="contract-hero-foot"><span><i/> Registre sécurisé de votre organisation</span><span>CONTRACTS · 01</span></div></div><div className="contract-hero-object" aria-hidden="true"><i/><b/><span>§</span></div></section>
      <section className="contract-metrics">
        <article data-glass-host><GlassLayer material="clear" blur={0.2}/><span>Contrats suivis</span><strong>{totalContractCount}</strong><small>Total exact de l’organisation</small></article>
        <article data-glass-host><GlassLayer material="clear" blur={0.2}/><span>Contrats actifs</span><strong>{activeCount}</strong><small>Total exact de l’organisation</small></article>
        <article data-glass-host><GlassLayer material="clear" blur={0.2}/><span>Obligations ouvertes</span><strong>{openCount}</strong><small>Total exact sur les contrats actifs</small></article>
        <article data-glass-host><GlassLayer material="clear" blur={0.2}/><span>À échéance sous 7 jours</span><strong>{dueSoonCount}</strong><small>Total exact · date locale de l’organisation</small></article>
        <article className={overdueCount?"is-warning":""} data-glass-host><GlassLayer material="clear" blur={0.2}/><span>Échéances dépassées</span><strong>{overdueCount}</strong><small>Total exact · date locale de l’organisation</small></article>
      </section>
      <section className="contract-deadline-panel" data-glass-host aria-labelledby="contract-deadline-title"><GlassLayer material="clear" blur={0.18}/>
        <div className="workspace-section-heading"><div><p className="eyebrow">PILOTAGE DES ENGAGEMENTS</p><h2 id="contract-deadline-title">Échéances prioritaires</h2></div><span>{priorityObligations.length} priorité(s) affichée(s)</span></div>
        {priorityObligations.length? <div className="contract-deadline-list">{priorityObligations.map(item=>{
          const dueState=getObligationDueState(item.due_date,today);
          return <article className={"contract-deadline-item is-"+dueState.kind} key={item.obligation_id}>
            <div className="contract-deadline-copy"><span className="contract-number">{item.contract_number}</span><strong>{item.obligation_title}</strong><small>{item.contract_title} · {obligationType[item.obligation_type]??item.obligation_type}</small></div>
            <div className="contract-deadline-status"><span>{obligationDueLabel(dueState)}</span><small>Échéance : {item.due_date}</small></div>
            <Link href={"/app/"+organizationId+"/contracts/"+item.contract_id+"#obligation-"+item.obligation_id}>Consulter</Link>
          </article>;
        })}</div>:<div className="workspace-empty contract-deadline-empty"><p>Aucune échéance urgente dans les sept prochains jours. Les obligations ouvertes restent suivies dans le registre.</p></div>}
        <p className="contract-muted">Les rappels sont envoyés dans PACTORA au responsable et au propriétaire du contrat. Les retards persistants sont escaladés aux administrateurs de l’organisation.</p>
      </section>
      <section className="workspace-section contract-create-section" data-glass-host><GlassLayer material="clear" blur={0.18}/>
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Créer un contrat</h2></div><span>Numérotation automatique</span></div>
        <ContractCreateForm organizationId={organizationId} currency={organization.currency_code} today={today}/>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE CONTRACTUEL</p><h2>Contrats enregistrés</h2></div><span>{contractsCount.toLocaleString("fr-FR")} contrat(s) · page {currentPage}</span></div>
        {loadError?<p className="auth-error">Le registre contractuel n&apos;a pas pu être chargé intégralement.</p>:null}
        {scopeWarnings.length?<div className="contract-muted" role="status"><strong>Limites de chargement :</strong> {scopeWarnings.join(" ")}</div>:null}
        {!contractRows.length&&!loadError?<p className="workspace-empty">Aucun contrat enregistré. Créez votre premier engagement ci-dessus.</p>:null}
        <div className="contract-list">
          {contractRows.map(contract=>{
            const items=obligationsByContract.get(contract.id)??[];
            const proofs=evidenceByContract.get(contract.id)??[];
            const approval=approvalByContract.get(contract.id);
            return <article className="contract-card" id={"contract-"+contract.id} key={contract.id}>
              <header className="contract-card-header"><div><span className="contract-number">{contract.contract_number}</span><h3>{contract.title}</h3><p>{contract.counterparty_name} · {typeLabels[contract.contract_type]??contract.contract_type}</p></div><span className={"contract-status status-"+contract.status}>{statusLabels[contract.status]??contract.status}</span></header>
              <div className="contract-detail-link"><Link href={"/app/"+organizationId+"/contracts/"+contract.id}>Ouvrir le dossier complet et l’historique ↗</Link></div>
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
                {!items.length?<p className="contract-muted">Aucune obligation enregistrée.</p>:items.map(item=>{
                  const dueState=contract.status==="active"&&["open","in_progress"].includes(item.status)?getObligationDueState(item.due_date,today):null;
                  return <div className={"contract-obligation"+(dueState&&dueState.kind==="overdue"?" is-overdue":"")} id={"obligation-"+item.id} key={item.id}>
                    <div><strong>{item.title}</strong><span>{obligationType[item.obligation_type]??item.obligation_type} · {obligationStatus[item.status]??item.status}{item.due_date?" · "+item.due_date:""}</span>
                      {dueState&&dueState.kind!=="future"&&dueState.kind!=="undated"?<small className={"contract-due-label is-"+dueState.kind}>{obligationDueLabel(dueState)}</small>:null}
                    </div><ObligationStatusForm organizationId={organizationId} obligationId={item.id} status={item.status}/>
                  </div>;
                })}
              </div>
              <div className="contract-evidence"><div className="contract-subheading"><strong>Éléments de preuve</strong><span>{proofs.length}</span></div>
                {proofs.map(proof=><div className="contract-proof" key={proof.id}><strong>{proof.label}</strong>{proof.evidence_type==="document_reference"&&proof.document_id?<Link href={"/app/"+organizationId+"/files/"+proof.document_id}>Ouvrir le document privé ↗</Link>:proof.evidence_type==="url"?<a href={proof.reference} target="_blank" rel="noopener noreferrer">{proof.reference} ↗</a>:<span>{proof.reference}</span>}</div>)}
                <ContractEvidenceForm organizationId={organizationId} contractId={contract.id} obligations={items.map(item=>({id:item.id,title:item.title}))} documents={documentRows}/>
              </div>
            </article>;
          })}
        </div>
        <nav className="contract-history-pager" aria-label="Pagination du registre">
          <span>{contractsCount.toLocaleString("fr-FR")} contrat(s) · page {currentPage} sur {Math.max(1,Math.ceil(contractsCount/CONTRACT_PAGE_SIZE))}</span>
          <div>
            {currentPage>1?<Link href={"/app/"+organizationId+"/contracts?page="+(currentPage-1)}>Précédent</Link>:<span aria-disabled="true">Précédent</span>}
            {currentPage<Math.ceil(contractsCount/CONTRACT_PAGE_SIZE)?<Link href={"/app/"+organizationId+"/contracts?page="+(currentPage+1)}>Suivant</Link>:<span aria-disabled="true">Suivant</span>}
          </div>
        </nav>
      </section>
      <p className="contract-disclaimer">Le registre PACTORA documente le suivi opérationnel. Il ne constitue pas une signature électronique qualifiée ni une validation juridique de l&apos;accord.</p>
    </main>
  </WorkspaceShell>;
}
