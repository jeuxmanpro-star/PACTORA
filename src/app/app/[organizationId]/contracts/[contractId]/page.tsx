import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatMinorAmount } from "@/lib/money";
import { documentTemplateSchema, getDefaultDocumentTemplate } from "@/lib/document-design";
import { DocumentPrintView } from "../../documents/document-print-view";
import { PrintDocumentButton } from "../../documents/print-button";
import { getObligationDueState, obligationDueLabel } from "@/lib/contract-dates";
import { ContractStatusForm, ObligationStatusForm, ContractEvidenceForm, ContractApprovalRequestForm, ContractApprovalDecisionForm, ContractApprovalCancelForm } from "../../contract-forms";
import { LinkPreviewCard } from "../link-preview-card";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 25;
type Search = { obligationsPage?: string; evidencePage?: string; approvalsPage?: string; eventsPage?: string };
type Contract = { id:string; contract_number:string; title:string; counterparty_name:string; contract_type:string; status:string; currency:string; value_minor:number|string|null; start_date:string|null; end_date:string|null; notes:string|null; owner_user_id:string|null; created_at:string; updated_at:string; document_template_id:string|null; document_template_revision:number|null; document_template_snapshot:unknown|null };
type Obligation = { id:string; contract_id:string; title:string; description:string|null; obligation_type:string; status:string; due_date:string|null; amount_minor:number|string|null; currency:string|null; responsible_user_id:string|null };
type Evidence = { id:string; contract_id:string; obligation_id:string|null; evidence_type:string; label:string; reference:string; document_id:string|null; created_at:string };
type Approval = { id:string; contract_id:string; requested_by:string; status:string; request_note:string|null; decision_note:string|null; decided_by:string|null; decided_at:string|null; created_at:string };
type Event = { id:string; event_type:string; actor_user_id:string; details:Record<string,unknown>; created_at:string; obligation_id:string|null };
const statusLabels:Record<string,string>={draft:"Brouillon",active:"Actif",completed:"Terminé",terminated:"Résilié",archived:"Archivé"};
const obligationStatus:Record<string,string>={open:"À faire",in_progress:"En cours",fulfilled:"Réalisée",waived:"Levée",cancelled:"Annulée"};
const approvalLabels:Record<string,string>={pending:"En attente",approved:"Approuvée",rejected:"Refusée",cancelled:"Retirée"};
const eventLabels:Record<string,string>={"contract.created":"Contrat créé","contract.status_changed":"Statut du contrat modifié","obligation.created":"Obligation créée","obligation.status_changed":"Statut d’une obligation modifié","evidence.added":"Preuve ajoutée","contract.approval_requested":"Approbation demandée","contract.approved":"Contrat approuvé","contract.rejected":"Contrat refusé","contract.approval_cancelled":"Demande d’approbation retirée"};
function parsePage(value:string|undefined){const n=Number(value);return Number.isSafeInteger(n)&&n>0?Math.min(n,100000):1;}
function pagerHref(org:string,id:string,key:string,page:number,search:Search){const params=new URLSearchParams();for(const [k,v] of Object.entries(search))if(v)params.set(k,v);if(page<=1)params.delete(key);else params.set(key,String(page));const query=params.toString();return "/app/"+org+"/contracts/"+id+(query?"?"+query:"");}
function Pager({org,id,label,page,count,keyName,search}:{org:string;id:string;label:string;page:number;count:number;keyName:keyof Search;search:Search}){
 const pages=Math.max(1,Math.ceil(count/PAGE_SIZE));
 return <nav className="contract-history-pager" aria-label={"Pagination "+label}><span>{count.toLocaleString("fr-FR")} élément(s) · page {page} sur {pages}</span><div>{page>1?<Link href={pagerHref(org,id,keyName,page-1,search)}>Précédent</Link>:<span aria-disabled="true">Précédent</span>}{page<pages?<Link href={pagerHref(org,id,keyName,page+1,search)}>Suivant</Link>:<span aria-disabled="true">Suivant</span>}</div></nav>;
}
export default async function ContractDetailPage({params,searchParams}:{params:Promise<{organizationId:string;contractId:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const {organizationId,contractId}=await params;const rawSearch=await searchParams;const search:Search={obligationsPage:typeof rawSearch.obligationsPage==="string"?rawSearch.obligationsPage:undefined,evidencePage:typeof rawSearch.evidencePage==="string"?rawSearch.evidencePage:undefined,approvalsPage:typeof rawSearch.approvalsPage==="string"?rawSearch.approvalsPage:undefined,eventsPage:typeof rawSearch.eventsPage==="string"?rawSearch.eventsPage:undefined};
 let supabase;try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))notFound();
 const [{data:organization,error:orgError},{data:contract,error:contractError}]=await Promise.all([
  supabase.from("organizations").select("id,name,legal_name,contact_email,contact_phone,address_line1,address_line2,city,region,postal_code,country_code,currency_code,timezone").eq("id",organizationId).maybeSingle(),
  supabase.from("contracts").select("id,contract_number,title,counterparty_name,contract_type,status,currency,value_minor,start_date,end_date,notes,owner_user_id,created_at,updated_at,document_template_id,document_template_revision,document_template_snapshot").eq("organization_id",organizationId).eq("id",contractId).maybeSingle()
 ]);
 if(orgError||!organization||contractError||!contract)notFound();
 const op=parsePage(search.obligationsPage),ep=parsePage(search.evidencePage),ap=parsePage(search.approvalsPage),hp=parsePage(search.eventsPage);
 const from=(p:number)=>(p-1)*PAGE_SIZE,to=(p:number)=>from(p)+PAGE_SIZE-1;
 const [obligationsQ,obligationOptionsQ,evidenceQ,approvalsQ,pendingApprovalQ,eventsQ,documentsQ,printObligationsQ]=await Promise.all([
  supabase.from("contract_obligations").select("id,contract_id,title,description,obligation_type,status,due_date,amount_minor,currency,responsible_user_id",{count:"exact"}).eq("organization_id",organizationId).eq("contract_id",contractId).order("due_date",{ascending:true,nullsFirst:false}).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from(op),to(op)),
  supabase.from("contract_obligations").select("id,title",{count:"exact"}).eq("organization_id",organizationId).eq("contract_id",contractId).order("due_date",{ascending:true,nullsFirst:false}).order("id",{ascending:false}).range(0,499),
  supabase.from("contract_evidence").select("id,contract_id,obligation_id,evidence_type,label,reference,document_id,created_at",{count:"exact"}).eq("organization_id",organizationId).eq("contract_id",contractId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from(ep),to(ep)),
  supabase.from("contract_approvals").select("id,contract_id,requested_by,status,request_note,decision_note,decided_by,decided_at,created_at",{count:"exact"}).eq("organization_id",organizationId).eq("contract_id",contractId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from(ap),to(ap)),
  supabase.from("contract_approvals").select("id,contract_id,requested_by,status,request_note,decision_note,decided_by,decided_at,created_at").eq("organization_id",organizationId).eq("contract_id",contractId).eq("status","pending").maybeSingle(),
  supabase.from("contract_events").select("id,event_type,actor_user_id,details,created_at,obligation_id",{count:"exact"}).eq("organization_id",organizationId).eq("contract_id",contractId).order("created_at",{ascending:false}).order("id",{ascending:false}).range(from(hp),to(hp)),
  supabase.from("documents").select("id,title").eq("organization_id",organizationId).eq("status","active").is("archived_at",null).order("updated_at",{ascending:false}).limit(100),
  supabase.from("contract_obligations").select("id,title,obligation_type,status,due_date,amount_minor,currency").eq("organization_id",organizationId).eq("contract_id",contractId).order("due_date",{ascending:true,nullsFirst:false}).limit(500)
 ]);
 const obligations=(obligationsQ.data??[]) as Obligation[],obligationOptions=obligationOptionsQ.data??[],evidence=(evidenceQ.data??[]) as Evidence[],approvals=(approvalsQ.data??[]) as Approval[],events=(eventsQ.data??[]) as Event[];
 const printObligations=(printObligationsQ.data??[]) as Array<{id:string;title:string;obligation_type:string;status:string;due_date:string|null;amount_minor:number|string|null;currency:string|null}>;
 const {data:defaultContractTemplate}=contract.status==="draft"
   ? await supabase.from("organization_document_templates").select("id,config,is_default").eq("organization_id",organizationId).eq("document_type","contract").eq("is_default",true).is("archived_at",null).maybeSingle()
   : {data:null};
 const contractSnapshot=contract.document_template_snapshot
   ? documentTemplateSchema.safeParse({...contract.document_template_snapshot,id:contract.document_template_id??undefined,isDefault:false})
   : null;
 const contractTemplate=contractSnapshot?.success
   ? contractSnapshot.data
   : defaultContractTemplate
     ? documentTemplateSchema.safeParse({...defaultContractTemplate.config,id:defaultContractTemplate.id,isDefault:defaultContractTemplate.is_default}).data??getDefaultDocumentTemplate("contract")
     : getDefaultDocumentTemplate("contract");
 const documents=documentsQ.data??[];
 const versionIds=documents.length?await supabase.from("document_versions").select("document_id").eq("organization_id",organizationId).in("document_id",documents.map(d=>d.id)).limit(500):null;
 const versioned=new Set((versionIds?.data??[]).map(v=>v.document_id));
 const selectableDocuments=documents.filter(d=>versioned.has(d.id));
 const errors=[obligationsQ.error,obligationOptionsQ.error,evidenceQ.error,approvalsQ.error,pendingApprovalQ.error,eventsQ.error,documentsQ.error,versionIds?.error].filter(Boolean);
 const todayParts=new Intl.DateTimeFormat("en-CA",{timeZone:organization.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=[todayParts.find(p=>p.type==="year")?.value,todayParts.find(p=>p.type==="month")?.value,todayParts.find(p=>p.type==="day")?.value].join("-");
 const canApprove=["owner","admin"].includes(membership.role);
 const pendingApproval=(pendingApprovalQ.data??null) as Approval|null;
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="contracts" canViewAudit={canApprove} canManageTeam={canApprove} canManageFinance>
  <main className="workspace-content contract-page contract-detail-page">
   <Link className="contract-back-link" href={"/app/"+organizationId+"/contracts"}>← Retour au registre</Link>
   <section className="workspace-intro"><p className="eyebrow">DOSSIER CONTRACTUEL / {contract.contract_number}</p><h1>{contract.title}</h1><p>{contract.counterparty_name} · {contract.contract_type}</p><div className="workspace-header-actions"><PrintDocumentButton/></div></section>
   <section className="contract-detail-overview"><div><span>Statut</span><strong>{statusLabels[contract.status]??contract.status}</strong></div><div><span>Valeur contractuelle</span><strong>{contract.value_minor===null?"Non définie":formatMinorAmount(Number(contract.value_minor),contract.currency)}</strong></div><div><span>Date de début</span><strong>{contract.start_date??"Non définie"}</strong></div><div><span>Date de fin</span><strong>{contract.end_date??"Non définie"}</strong></div><div><span>Créé le</span><strong>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeZone:organization.timezone}).format(new Date(contract.created_at))}</strong></div><div><span>Dernière modification</span><strong>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone}).format(new Date(contract.updated_at))}</strong></div></section>
   {contract.notes?<section className="workspace-section contract-detail-notes"><h2>Notes internes</h2><p>{contract.notes}</p></section>:null}
   <section className="workspace-section contract-detail-section"><div className="workspace-section-heading"><div><p className="eyebrow">GOUVERNANCE</p><h2>Cycle de vie et approbation</h2></div><span>{statusLabels[contract.status]??contract.status}</span></div>
    <ContractStatusForm organizationId={organizationId} contractId={contractId} status={contract.status}/>
    {pendingApproval?<div className="contract-approval-panel"><div className="contract-subheading"><strong>Demande en attente</strong><span>En attente d’un décideur</span></div>{pendingApproval.request_note?<p className="contract-muted">{pendingApproval.request_note}</p>:null}{canApprove&&pendingApproval.requested_by!==auth.user.id?<ContractApprovalDecisionForm organizationId={organizationId} approvalId={pendingApproval.id}/>:<p className="contract-muted">Le demandeur ne peut pas approuver sa propre demande.</p>}{(pendingApproval.requested_by===auth.user.id||canApprove)?<ContractApprovalCancelForm organizationId={organizationId} approvalId={pendingApproval.id}/>:null}</div>:null}
    {contract.status==="draft"&&!pendingApproval?<ContractApprovalRequestForm organizationId={organizationId} contractId={contractId}/>:null}
   </section>
   <section className="workspace-section contract-detail-section"><div className="workspace-section-heading"><div><p className="eyebrow">SUIVI OPÉRATIONNEL</p><h2>Obligations</h2></div><span>{obligationsQ.count??0} au total</span></div>
    {obligations.map(item=>{const due=contract.status==="active"&&["open","in_progress"].includes(item.status)?getObligationDueState(item.due_date,today):null;return <article className="contract-history-row" id={"obligation-"+item.id} key={item.id}><div><strong>{item.title}</strong><p>{item.obligation_type} · {obligationStatus[item.status]??item.status}{item.due_date?" · "+item.due_date:""}</p>{item.description?<p>{item.description}</p>:null}{due?<small className={"contract-due-label is-"+due.kind}>{obligationDueLabel(due)}</small>:null}</div><div className="contract-history-row-actions">{item.amount_minor!==null&&item.currency?<strong>{formatMinorAmount(Number(item.amount_minor),item.currency)}</strong>:null}<ObligationStatusForm organizationId={organizationId} obligationId={item.id} status={item.status}/></div></article>})}
    {!obligations.length?<p className="workspace-empty">Aucune obligation enregistrée.</p>:null}<Pager org={organizationId} id={contractId} label="obligations" page={op} count={obligationsQ.count??0} keyName="obligationsPage" search={search}/>
   </section>
   <section className="workspace-section contract-detail-section"><div className="workspace-section-heading"><div><p className="eyebrow">TRAÇABILITÉ DOCUMENTAIRE</p><h2>Éléments de preuve</h2></div><span>{evidenceQ.count??0} au total</span></div>
    {evidence.map(item=><article className="contract-history-row" key={item.id}><div><strong>{item.label}</strong><p>{item.evidence_type} · {new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone}).format(new Date(item.created_at))}</p>{item.evidence_type==="document_reference"&&item.document_id?<Link href={"/app/"+organizationId+"/files/"+item.document_id}>Ouvrir le document privé ↗</Link>:item.evidence_type==="url"?<LinkPreviewCard url={item.reference} organizationId={organizationId}/>:<p>{item.reference}</p>}</div></article>)}
    {!evidence.length?<p className="workspace-empty">Aucune preuve enregistrée.</p>:null}<Pager org={organizationId} id={contractId} label="preuves" page={ep} count={evidenceQ.count??0} keyName="evidencePage" search={search}/>{(obligationOptionsQ.count??0)>500?<p className="contract-muted">Le sélecteur d’obligations présente les 500 premières entrées ; toutes les obligations restent consultables dans la liste paginée ci-dessus.</p>:null}<ContractEvidenceForm organizationId={organizationId} contractId={contractId} obligations={obligationOptions} documents={selectableDocuments}/>
   </section>
   <section className="workspace-section contract-detail-section"><div className="workspace-section-heading"><div><p className="eyebrow">CONTRÔLE INTERNE</p><h2>Historique des approbations</h2></div><span>{approvalsQ.count??0} au total</span></div>
    {approvals.map(item=><article className="contract-history-row" key={item.id}><div><strong>{approvalLabels[item.status]??item.status}</strong><p>Demandeur : {item.requested_by}</p>{item.request_note?<p>Demande : {item.request_note}</p>:null}{item.decision_note?<p>Décision : {item.decision_note}</p>:null}{item.decided_by?<p>Décideur : {item.decided_by}</p>:null}<small>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone}).format(new Date(item.created_at))}{item.decided_at?" · décision le "+new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone}).format(new Date(item.decided_at)):""}</small></div></article>)}
    {!approvals.length?<p className="workspace-empty">Aucune demande d’approbation.</p>:null}<Pager org={organizationId} id={contractId} label="approbations" page={ap} count={approvalsQ.count??0} keyName="approvalsPage" search={search}/>
   </section>
   <section className="workspace-section contract-detail-section"><div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL IMMUTABLE</p><h2>Événements du dossier</h2></div><span>{eventsQ.count??0} au total</span></div>
    {events.map(item=><article className="contract-history-row" key={item.id}><div><strong>{eventLabels[item.event_type]??item.event_type}</strong><p>Acteur : {item.actor_user_id}</p>{item.obligation_id?<p>Obligation : {item.obligation_id}</p>:null}<small>{new Intl.DateTimeFormat("fr-FR",{dateStyle:"medium",timeStyle:"short",timeZone:organization.timezone}).format(new Date(item.created_at))}</small><pre>{JSON.stringify(item.details,null,2)}</pre></div></article>)}
    {!events.length?<p className="workspace-empty">Aucun événement enregistré.</p>:null}<Pager org={organizationId} id={contractId} label="événements" page={hp} count={eventsQ.count??0} keyName="eventsPage" search={search}/>
   </section>
   {errors.length?<p className="auth-error">Une ou plusieurs sections du dossier n’ont pas pu être chargées. Actualisez la page avant de prendre une décision.</p>:null}
   <p className="contract-disclaimer">Ce dossier conserve la trace opérationnelle du contrat. Il ne remplace ni la signature des parties, ni une validation juridique, ni une signature électronique qualifiée.</p>
   <DocumentPrintView
    organization={organization}
    contact={{display_name:contract.counterparty_name,email:null,phone:null,tax_identifier:null,address:null}}
    document={{id:contract.id,document_number:contract.contract_number,document_type:"contract",status:contract.status,issue_date:contract.start_date??contract.created_at.slice(0,10),due_date:contract.end_date,currency:contract.currency,subtotal_minor:String(contract.value_minor??0),tax_minor:"0",total_minor:String(contract.value_minor??0),notes:null}}
    lines={[]}
    template={contractTemplate}
    contractDetails={{title:contract.title,contractType:contract.contract_type,status:statusLabels[contract.status]??contract.status,startDate:contract.start_date,endDate:contract.end_date,valueMinor:contract.value_minor===null?null:String(contract.value_minor),obligations:printObligations.map(item=>({id:item.id,title:item.title,type:item.obligation_type,status:obligationStatus[item.status]??item.status,dueDate:item.due_date,amountMinor:item.amount_minor===null?null:String(item.amount_minor),currency:item.currency}))}}
   />
  </main>
 </WorkspaceShell>;
}
