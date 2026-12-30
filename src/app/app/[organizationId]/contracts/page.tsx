import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getObligationDueState, obligationDueLabel } from "@/lib/contract-dates";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { buildAccordGraph } from "@/lib/accord-graph";
import { AccordGraphView } from "./accord-graph";
import { ContractCreateForm, ContractStatusForm } from "../contract-forms";

export const dynamic = "force-dynamic";
type ContractRow = {
  id:string; contract_number:string; title:string; counterparty_name:string;
  contract_type:string; status:string; currency:string; value_minor:number|string|null;
  start_date:string|null; end_date:string|null;
};
type ObligationRow = {
  id:string; contract_id:string; title:string; status:string; due_date:string|null;
};
type EvidenceRow = { id:string; contract_id:string; obligation_id:string|null; label:string; document_id:string|null };

type PriorityObligationRow = { as_of_date:string; obligation_id:string; contract_id:string; contract_number:string; contract_title:string; obligation_title:string; obligation_type:string; status:string; due_date:string };
const statusLabels:Record<string,string>={draft:"Brouillon",active:"Actif",completed:"Terminé",terminated:"Résilié",archived:"Archivé"};
const typeLabels:Record<string,string>={service:"Service",sale:"Vente",purchase:"Achat",employment:"Emploi",partnership:"Partenariat",lease:"Bail",other:"Autre"};
const obligationStatus:Record<string,string>={open:"À faire",in_progress:"En cours",fulfilled:"Réalisée",waived:"Levée",cancelled:"Annulée"};
const obligationType:Record<string,string>={deliverable:"Livrable",payment:"Paiement",milestone:"Jalon",compliance:"Conformité",renewal:"Renouvellement",other:"Autre"};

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
  const [{data:contracts,count:contractsResultCount,error:contractsError},{data:summaryData,error:summaryError},{data:priorityData,error:priorityError}]=await Promise.all([
    supabase.from("contracts").select("id,contract_number,title,counterparty_name,contract_type,status,currency,value_minor,start_date,end_date",{count:"exact"}).eq("organization_id",organizationId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(contractFrom,contractFrom+CONTRACT_PAGE_SIZE-1) as unknown as Promise<{data:ContractRow[]|null;count:number|null;error:{message:string}|null}>,
    supabase.rpc("get_contract_register_summary",{target_organization_id:organizationId}) as unknown as Promise<{data:{as_of_date:string;total_contracts:number|string;active_contracts:number|string;open_obligations:number|string;due_soon_obligations:number|string;overdue_obligations:number|string}[]|null;error:{message:string}|null}>,
    supabase.rpc("get_contract_priority_obligations",{target_organization_id:organizationId}) as unknown as Promise<{data:PriorityObligationRow[]|null;error:{message:string}|null}>,
  ]);
  const contractRows=contracts??[];
  // The relationship map renders at most 12 contracts. Load only those records
  // and only the fields the graph actually displays.
  const graphContractIds=contractRows.slice(0,12).map(contract=>contract.id);
  let obligationRows:ObligationRow[]=[];
  let evidenceRows:EvidenceRow[]=[];
  let obligationsError:{message:string}|null=null;
  let evidenceError:{message:string}|null=null;
  if(graphContractIds.length){
    const [obligationsResult,evidenceResult]=await Promise.all([
      supabase.from("contract_obligations").select("id,contract_id,title,status,due_date").eq("organization_id",organizationId).in("contract_id",graphContractIds).order("due_date",{ascending:true}).limit(1000) as unknown as Promise<{data:ObligationRow[]|null;error:{message:string}|null}>,
      supabase.from("contract_evidence").select("id,contract_id,obligation_id,label,document_id").eq("organization_id",organizationId).in("contract_id",graphContractIds).order("created_at",{ascending:false}).limit(1000) as unknown as Promise<{data:EvidenceRow[]|null;error:{message:string}|null}>,
    ]);
    obligationRows=obligationsResult.data??[];
    evidenceRows=evidenceResult.data??[];
    obligationsError=obligationsResult.error;
    evidenceError=evidenceResult.error;
  }
  const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const today=summaryData?.[0]?.as_of_date??[todayParts.find(p=>p.type==="year")?.value,todayParts.find(p=>p.type==="month")?.value,todayParts.find(p=>p.type==="day")?.value].join("-");
  const contractsCount=contractsResultCount??0;
  const accordGraph = buildAccordGraph(organizationId, contractRows, obligationRows, evidenceRows);
  const summary=summaryData?.[0];
  const activeCount=Number(summary?.active_contracts??0);
  const openCount=Number(summary?.open_obligations??0);
  const totalContractCount=Number(summary?.total_contracts??0);
  const overdueCount=Number(summary?.overdue_obligations??0);
  const dueSoonCount=Number(summary?.due_soon_obligations??0);
  const priorityObligations=(priorityData??[]) as PriorityObligationRow[];
  const loadError=contractsError??obligationsError??evidenceError??summaryError??priorityError;
  const scopeWarnings=[
    contractRows.length===CONTRACT_PAGE_SIZE?"Cette page affiche au maximum 50 contrats.":null,
    obligationRows.length===1000?"La carte relationnelle est limitée aux 1 000 premières obligations des 12 contrats représentés. Les dossiers individuels conservent leur pagination complète.":null,
    evidenceRows.length===1000?"La carte relationnelle est limitée aux 1 000 preuves les plus récentes des 12 contrats représentés. Les dossiers individuels conservent leur pagination complète.":null,
  ].filter((item):item is string=>Boolean(item));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="contracts" canViewAudit={["owner","admin"].includes(membership.role)} canManageTeam={["owner","admin"].includes(membership.role)} canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content contract-page">
      <WorkspaceModuleRail organizationId={organizationId} active="contracts" showOperations={["owner","admin"].includes(membership.role)} />
      <section className="workspace-intro"><p className="eyebrow">ENGAGEMENTS / SUIVI DES OBLIGATIONS</p><h1>Contrats & engagements.</h1><p>Centralisez vos accords, échéances, livrables et éléments de preuve dans un registre traçable.</p></section>
      <section className="contract-metrics">
        <article><span>Contrats suivis</span><strong>{totalContractCount}</strong><small>Total exact de l’organisation</small></article>
        <article><span>Contrats actifs</span><strong>{activeCount}</strong><small>Total exact de l’organisation</small></article>
        <article><span>Obligations ouvertes</span><strong>{openCount}</strong><small>Total exact sur les contrats actifs</small></article>
        <article><span>À échéance sous 7 jours</span><strong>{dueSoonCount}</strong><small>Total exact · date locale de l’organisation</small></article>
        <article className={overdueCount?"is-warning":""}><span>Échéances dépassées</span><strong>{overdueCount}</strong><small>Total exact · date locale de l’organisation</small></article>
      </section>
      <section className="contract-deadline-panel" aria-labelledby="contract-deadline-title">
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
      <AccordGraphView graph={accordGraph} />
      <section className="workspace-section contract-create-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">NOUVEL ENGAGEMENT</p><h2>Créer un contrat</h2></div><span>Numérotation automatique</span></div>
        <ContractCreateForm organizationId={organizationId} currency={organization.currency_code} today={today}/>
      </section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE CONTRACTUEL</p><h2>Contrats enregistrés</h2></div><div className="contract-register-actions"><Link className="quiet-button" href="#accord-graph-title">Voir l’Accord Graph ↗</Link><span>{contractsCount.toLocaleString("fr-FR")} contrat(s) · page {currentPage}</span></div></div>
        {loadError?<p className="auth-error">Le registre contractuel n&apos;a pas pu être chargé intégralement.</p>:null}
        {scopeWarnings.length?<div className="contract-muted" role="status"><strong>Limites de chargement :</strong> {scopeWarnings.join(" ")}</div>:null}
        {!contractRows.length&&!loadError?<p className="workspace-empty">Aucun contrat enregistré. Créez votre premier engagement ci-dessus.</p>:null}
        <div className="contract-list">
          {contractRows.map(contract=>(
            <article className="contract-card" id={"contract-"+contract.id} key={contract.id}>
              <header className="contract-card-header"><div><span className="contract-number">{contract.contract_number}</span><h3>{contract.title}</h3><p>{contract.counterparty_name} · {typeLabels[contract.contract_type]??contract.contract_type}</p></div><span className={"contract-status status-"+contract.status}>{statusLabels[contract.status]??contract.status}</span></header>
              <div className="contract-meta"><span>Début : {contract.start_date??"Non défini"}</span><span>Fin : {contract.end_date??"Non définie"}</span><strong>{contract.value_minor===null?"Valeur non définie":formatMinorAmount(Number(contract.value_minor),contract.currency)}</strong></div>
              <div className="contract-card-actions"><ContractStatusForm organizationId={organizationId} contractId={contract.id} status={contract.status}/></div>
              <div className="contract-detail-link"><Link href={"/app/"+organizationId+"/contracts/"+contract.id}>Ouvrir le dossier complet : obligations, preuves, approbations et historique ↗</Link></div>
            </article>
          ))}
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
