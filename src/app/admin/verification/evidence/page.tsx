import {notFound,redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {TrustReviewForm} from "./review-form";
export const dynamic="force-dynamic";
type SearchParams=Promise<{status?:string;search?:string;priority?:string}>;
const statusLabels:Record<string,string>={uploaded:"À examiner",under_review:"En cours d’examen",accepted:"Acceptée",rejected:"Refusée",replacement_requested:"Remplacement demandé",expired:"Expirée"};
const trustLabels:Record<string,string>={draft:"Brouillon",incomplete:"Incomplet",submitted:"Soumis",in_review:"En revue",needs_information:"Informations requises",evidence_accepted:"Pièces acceptées",provider_pending:"Contrôle externe en attente",verified:"Vérifié",rejected:"Refusé",expired:"Expiré"};
const categoryLabels:Record<string,string>={registration_certificate:"Registre / immatriculation",tax_registration:"Identification fiscale",proof_of_address:"Justificatif d’adresse",director_identity:"Représentant légal",beneficial_ownership:"Bénéficiaires effectifs",board_mandate:"Mandat / nomination",operating_license:"Licence / autorisation",other:"Autre"};
const day=(value:string)=>new Date(value+"T00:00:00");
function daysUntil(value:string,now:Date){return Math.ceil((day(value).getTime()-new Date(now.getFullYear(),now.getMonth(),now.getDate()).getTime())/86400000);}
function priority(doc:{status:string;expires_at:string|null},now:Date){
 if(doc.expires_at&&daysUntil(doc.expires_at,now)<0)return {rank:0,label:"Expirée",reason:"Date d’expiration dépassée"};
 if(doc.status==="rejected"||doc.status==="replacement_requested")return {rank:1,label:"Action requise",reason:doc.status==="rejected"?"Pièce refusée":"Remplacement demandé"};
 if(doc.status==="uploaded")return {rank:2,label:"À examiner",reason:"Nouvelle pièce en attente de revue"};
 if(doc.status==="under_review")return {rank:3,label:"En examen",reason:"Décision opérateur attendue"};
 if(doc.status==="accepted"&&doc.expires_at&&daysUntil(doc.expires_at,now)<=30)return {rank:1,label:"Expiration proche",reason:daysUntil(doc.expires_at,now)===0?"Expire aujourd’hui":daysUntil(doc.expires_at,now)<0?"Expirée":"Expire dans "+daysUntil(doc.expires_at,now)+" jour(s)"};
 return {rank:4,label:"Suivi",reason:"Aucune action urgente détectée"};
}
export default async function TrustReviewConsolePage({searchParams}:{searchParams?:SearchParams}){
 let session;try{session=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await session.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 let admin;try{admin=createSupabaseAdminClient();}catch{notFound();}
 const {data:reviewer,error:reviewerError}=await admin.from("platform_verification_reviewers").select("user_id,display_name,active").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(reviewerError||!reviewer)notFound();
 const filters=searchParams?await searchParams:{};
 const selectedStatus=filters.status??"all",search=(filters.search??"").trim().toLocaleLowerCase("fr"),selectedPriority=filters.priority??"all";
 const {data:documents,error}=await admin.from("organization_verification_documents")
  .select("id,organization_id,category,title,status,latest_version_id,latest_version_number,expires_at,created_at")
  .order("created_at",{ascending:true}).limit(100);
 const ids=(documents??[]).map(x=>x.id),orgIds=[...new Set((documents??[]).map(x=>x.organization_id))];
 const [{data:versions},{data:organizations},{data:profiles},{data:events},{data:vaults},{data:assessments},{data:trustEvents},{data:providerEvents}]=ids.length?await Promise.all([
  admin.from("organization_verification_document_versions").select("id,document_id,version_number,original_filename,mime_type,byte_size,checksum_sha256,created_at").in("document_id",ids).order("version_number",{ascending:false}),
  admin.from("organizations").select("id,name").in("id",orgIds),
  admin.from("organization_verification_profiles").select("organization_id,legal_name,registration_country,registration_number,verification_status").in("organization_id",orgIds),
  admin.from("organization_verification_document_events").select("id,document_id,event_type,metadata,created_at,actor_user_id").in("document_id",ids).order("created_at",{ascending:false}),
  admin.from("organization_verification_evidence_vaults").select("id,document_id,document_version_id,snapshot_sha256,reviewer_user_id,created_at").in("document_id",ids),
  admin.from("organization_trust_assessments").select("id,organization_id,assessment_status,completeness_percent,evidence_total,evidence_accepted,evidence_blockers,provider_decision,assessment_sha256,assessed_at").in("organization_id",orgIds).order("assessed_at",{ascending:false}),
  admin.from("organization_trust_assessment_events").select("id,organization_id,assessment_id,previous_status,next_status,assessment_sha256,actor_user_id,created_at").in("organization_id",orgIds).order("created_at",{ascending:false}).limit(300),
  admin.from("organization_verification_provider_events").select("id,organization_id,provider_key,decision,reason_code,received_at,evidence_sha256").in("organization_id",orgIds).order("received_at",{ascending:false}).limit(100)
 ]):[{data:[]},{data:[]},{data:[]},{data:[]},{data:[]},{data:[]},{data:[]},{data:[]}];
 const orgMap=new Map((organizations??[]).map(x=>[x.id,x])),profileMap=new Map((profiles??[]).map(x=>[x.organization_id,x]));
 const trustMap=new Map((assessments??[]).slice().reverse().map(a=>[a.organization_id,a] as const));
 const versionMap=new Map<string,typeof versions>();for(const v of versions??[]){const a=versionMap.get(v.document_id)??[];a.push(v);versionMap.set(v.document_id,a);}
 const now=new Date(),all=(documents??[]).map(doc=>({doc,org:orgMap.get(doc.organization_id),profile:profileMap.get(doc.organization_id),trust:trustMap.get(doc.organization_id)}));
 const enriched=all.map(item=>({...item,urgency:priority(item.doc,now)})).sort((a,b)=>a.urgency.rank-b.urgency.rank||new Date(a.doc.created_at).getTime()-new Date(b.doc.created_at).getTime());
 const visible=enriched.filter(item=>(selectedStatus==="all"||item.doc.status===selectedStatus)&&(selectedPriority==="all"||(selectedPriority==="urgent"?item.urgency.rank<=1:selectedPriority==="pending"?[2,3].includes(item.urgency.rank):item.urgency.rank===4))&&(!search||[item.org?.name,item.profile?.legal_name,item.doc.title,item.doc.category].some(v=>v?.toLocaleLowerCase("fr").includes(search))));
 const counts={urgent:enriched.filter(x=>x.urgency.rank<=1).length,pending:enriched.filter(x=>[2,3].includes(x.urgency.rank)).length,expired:enriched.filter(x=>x.doc.expires_at&&daysUntil(x.doc.expires_at,now)<0).length,soon:enriched.filter(x=>x.doc.status==="accepted"&&x.doc.expires_at&&daysUntil(x.doc.expires_at,now)>=0&&daysUntil(x.doc.expires_at,now)<=30).length};
 return <main className="workspace-content" style={{maxWidth:"1180px",margin:"0 auto",padding:"2rem"}}>
  <section className="workspace-intro"><p className="eyebrow">PACTORA / PLATFORM OPERATIONS</p><h1>Trust Operations Intelligence.</h1>
   <p>File priorisée, alertes temporelles et historique des évaluations institutionnelles.</p>
   <p className="field-hint">Opérateur : {reviewer.display_name} · {documents?.length??0} pièces chargées (maximum 100 dans ce lot).</p></section>
  <section className="file-list" style={{marginBottom:"1.25rem"}}>
   <div className="workspace-section-heading"><h2>Vue opérationnelle</h2><span className="document-status">{visible.length} résultat(s)</span></div>
   <div className="sales-form-grid">
    <div className="team-governance-note"><strong>{counts.urgent}</strong><p>Priorité immédiate : pièces expirées, refusées, remplacement demandé ou expiration proche.</p></div>
    <div className="team-governance-note"><strong>{counts.pending}</strong><p>En attente de traitement : nouvelles pièces ou examens en cours.</p></div>
    <div className="team-governance-note"><strong>{counts.expired}</strong><p>Pièces dont la date d’expiration est dépassée.</p></div>
    <div className="team-governance-note"><strong>{counts.soon}</strong><p>Pièces acceptées arrivant à échéance sous 30 jours.</p></div>
   </div>
  </section>
  <section className="workspace-section" style={{marginBottom:"1.25rem"}}>
   <form method="get" className="sales-form">
    <div className="sales-form-grid">
     <label>Recherche organisation / pièce<input name="search" defaultValue={filters.search??""} placeholder="Nom, dénomination légale ou titre"/></label>
     <label>Statut de la pièce<select name="status" defaultValue={selectedStatus}><option value="all">Tous les statuts</option>{Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
     <label>Priorité<select name="priority" defaultValue={selectedPriority}><option value="all">Toutes</option><option value="urgent">Urgente</option><option value="pending">À traiter</option><option value="normal">Suivi normal</option></select></label>
    </div>
    <button className="sales-submit" type="submit">Appliquer les filtres</button>
    <a className="file-open" href="/admin/verification/evidence">Réinitialiser les filtres ↗</a>
   </form>
  </section>
  {error?<section className="workspace-empty"><h2>File de revue indisponible</h2><p>Le service de données n’a pas retourné la file.</p></section>:
   <section className="file-list">{visible.length?visible.map(({doc,org,profile,trust,urgency})=>{
    const current=(versionMap.get(doc.id)??[]).find(v=>v.id===doc.latest_version_id);
    const vault=(vaults??[]).find(v=>v.document_version_id===doc.latest_version_id);
    const history=(events??[]).filter(e=>e.document_id===doc.id).slice(0,8);
    const orgTrustHistory=(trustEvents??[]).filter(e=>e.organization_id===doc.organization_id).slice(0,8);
    const orgProviderHistory=(providerEvents??[]).filter(e=>e.organization_id===doc.organization_id).slice(0,5);
    const assessmentAge=trust?Math.floor((now.getTime()-new Date(trust.assessed_at).getTime())/3600000):null;
    const expiryDays=doc.expires_at?daysUntil(doc.expires_at,now):null;
    return <article className="workspace-section" key={doc.id} style={{marginBottom:"1rem"}}>
     <div className="workspace-section-heading"><div><p className="eyebrow">{categoryLabels[doc.category]??doc.category}</p><h2>{doc.title}</h2></div><span className="document-status">{statusLabels[doc.status]??doc.status}</span></div>
     <p><strong>{org?.name??"Organisation inconnue"}</strong> · {profile?.legal_name??"Profil légal non renseigné"} · {profile?.registration_country??"—"} · {profile?.registration_number??"—"}</p>
     <div className="team-governance-note" style={{margin:"0.75rem 0"}}><strong>Priorité : {urgency.label}</strong><p>{urgency.reason}</p>{doc.expires_at?<p>Échéance : {new Date(doc.expires_at+"T00:00:00").toLocaleDateString("fr-FR")} {expiryDays!==null&&expiryDays>=0?"· dans "+expiryDays+" jour(s)":""}</p>:null}</div>
     <div className="team-governance-note" style={{margin:"0.75rem 0"}}><strong>Évaluation de confiance : {trust?trustLabels[trust.assessment_status]??trust.assessment_status:"Pas encore calculée"}</strong><p>{trust?trust.completeness_percent+"% de complétude · "+trust.evidence_accepted+"/"+trust.evidence_total+" pièces acceptées · "+trust.evidence_blockers+" blocage(s) · fournisseur : "+(trust.provider_decision??"aucune décision"):"Aucun instantané disponible."}</p>{trust?<><p>Évaluation : {new Date(trust.assessed_at).toLocaleString("fr-FR")} {assessmentAge!==null&&assessmentAge>24?"· instantané de plus de 24 h":""}</p><code style={{overflowWrap:"anywhere"}}>SHA-256 : {trust.assessment_sha256}</code></>:null}</div>
     {current?<div className="file-card" style={{alignItems:"flex-start"}}><span className="file-icon">DOC</span><div style={{minWidth:0,flex:1}}>
      <strong>Version {current.version_number} · {current.original_filename}</strong><p>{current.mime_type} · {(current.byte_size/1024).toFixed(0)} Ko · {new Date(current.created_at).toLocaleString("fr-FR")}</p>
      <code style={{display:"block",overflowWrap:"anywhere"}}>SHA-256 fichier : {current.checksum_sha256}</code>
      <a className="file-open" href={"/admin/verification/evidence/"+doc.id+"/"+current.id}>Ouvrir la pièce sécurisée ↗</a></div></div>:<p className="auth-error">Version courante introuvable. Aucune décision possible.</p>}
     {vault?<p className="field-hint">Evidence Vault scellé · {vault.snapshot_sha256}</p>:null}
     {current?<TrustReviewForm documentId={doc.id} versionId={current.id} status={doc.status}/>:null}
     {history.length?<div style={{marginTop:"1rem"}}><h3>Historique des décisions</h3><ol className="verification-steps">{history.map(e=><li key={e.id}><strong>{e.event_type}</strong><span>{new Date(e.created_at).toLocaleString("fr-FR")}</span>{typeof e.metadata.message==="string"?<span>{e.metadata.message}</span>:null}</li>)}</ol></div>:null}
     {orgTrustHistory.length||orgProviderHistory.length?<div style={{marginTop:"1rem"}}><h3>Chronologie de confiance — organisation</h3><ol className="verification-steps">
      {orgTrustHistory.map(e=><li key={"trust-"+e.id}><strong>{e.previous_status??"Initial"} → {e.next_status}</strong><span>{new Date(e.created_at).toLocaleString("fr-FR")} · Évaluation immuable</span><code style={{overflowWrap:"anywhere"}}>{e.assessment_sha256}</code></li>)}
      {orgProviderHistory.map(e=><li key={"provider-"+e.id}><strong>Événement fournisseur : {e.decision}</strong><span>{e.provider_key} · {new Date(e.received_at).toLocaleString("fr-FR")}</span>{e.reason_code?<span>Motif : {e.reason_code}</span>:null}</li>)}
     </ol></div>:null}
    </article>;
   }):<div className="workspace-empty"><h2>Aucun dossier pour ces filtres.</h2><p>Modifiez les critères de recherche pour élargir la file.</p></div>}</section>}
  <p className="field-hint">Les alertes d’échéance sont calculées à l’ouverture de la console ; elles ne supposent aucun ordonnanceur en arrière-plan. Une évaluation ancienne est signalée, sans être modifiée automatiquement. Les priorités sont des règles de tri opérationnelles, pas un score de risque légal ou réglementaire.</p>
 </main>;
}
