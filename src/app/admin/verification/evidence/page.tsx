import {notFound,redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {TrustReviewForm} from "./review-form";
export const dynamic="force-dynamic";
const statusLabels:Record<string,string>={uploaded:"À examiner",under_review:"En cours d’examen",accepted:"Acceptée",rejected:"Refusée",replacement_requested:"Remplacement demandé",expired:"Expirée"};
const trustLabels:Record<string,string>={draft:"Brouillon",incomplete:"Incomplet",submitted:"Soumis",in_review:"En revue",needs_information:"Informations requises",evidence_accepted:"Pièces acceptées",provider_pending:"Contrôle externe en attente",verified:"Vérifié",rejected:"Refusé",expired:"Expiré"};
const categoryLabels:Record<string,string>={registration_certificate:"Registre / immatriculation",tax_registration:"Identification fiscale",proof_of_address:"Justificatif d’adresse",director_identity:"Représentant légal",beneficial_ownership:"Bénéficiaires effectifs",board_mandate:"Mandat / nomination",operating_license:"Licence / autorisation",other:"Autre"};
export default async function TrustReviewConsolePage(){
 let session;try{session=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await session.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 let admin;try{admin=createSupabaseAdminClient();}catch{notFound();}
 const {data:reviewer,error:reviewerError}=await admin.from("platform_verification_reviewers").select("user_id,display_name,active")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(reviewerError||!reviewer)notFound();
 const {data:documents,error}=await admin.from("organization_verification_documents")
  .select("id,organization_id,category,title,status,latest_version_id,latest_version_number,expires_at,created_at")
  .order("created_at",{ascending:true}).limit(100);
 const ids=(documents??[]).map(x=>x.id),orgIds=[...new Set((documents??[]).map(x=>x.organization_id))];
 const [{data:versions},{data:organizations},{data:profiles},{data:events},{data:vaults},{data:assessments}]=ids.length?await Promise.all([
  admin.from("organization_verification_document_versions").select("id,document_id,version_number,original_filename,mime_type,byte_size,checksum_sha256,created_at").in("document_id",ids).order("version_number",{ascending:false}),
  admin.from("organizations").select("id,name").in("id",orgIds),
  admin.from("organization_verification_profiles").select("organization_id,legal_name,registration_country,registration_number,verification_status").in("organization_id",orgIds),
  admin.from("organization_verification_document_events").select("id,document_id,event_type,metadata,created_at,actor_user_id").in("document_id",ids).order("created_at",{ascending:false}),
  admin.from("organization_verification_evidence_vaults").select("id,document_id,document_version_id,snapshot_sha256,reviewer_user_id,created_at").in("document_id",ids),
  admin.from("organization_trust_assessments").select("id,organization_id,assessment_status,completeness_percent,evidence_total,evidence_accepted,evidence_blockers,provider_decision,assessment_sha256,assessed_at").in("organization_id",orgIds).order("assessed_at",{ascending:false}),
 ]):[{data:[]},{data:[]},{data:[]},{data:[]},{data:[]},{data:[]}];
 const orgMap=new Map((organizations??[]).map(x=>[x.id,x])),profileMap=new Map((profiles??[]).map(x=>[x.organization_id,x]));
 const trustMap=new Map((assessments??[]).slice().reverse().map(assessment=>[assessment.organization_id,assessment] as const));
 const versionMap=new Map<string,typeof versions>();for(const v of versions??[]){const a=versionMap.get(v.document_id)??[];a.push(v);versionMap.set(v.document_id,a);}
 return <main className="workspace-content" style={{maxWidth:"1180px",margin:"0 auto",padding:"2rem"}}>
  <section className="workspace-intro"><p className="eyebrow">PACTORA / PLATFORM OPERATIONS</p><h1>Trust Review Console.</h1>
   <p>Examen des pièces institutionnelles, décisions traçables et scellement des preuves acceptées.</p>
   <p className="field-hint">Opérateur : {reviewer.display_name} · {documents?.length??0} dossiers chargés (maximum 100).</p></section>
  {error?<section className="workspace-empty"><h2>File de revue indisponible</h2><p>Le service de données n’a pas retourné la file.</p></section>:
   <section className="file-list">{documents?.length?documents.map(doc=>{
    const org=orgMap.get(doc.organization_id),profile=profileMap.get(doc.organization_id),trust=trustMap.get(doc.organization_id);
    const current=(versionMap.get(doc.id)??[]).find(v=>v.id===doc.latest_version_id);
    const vault=(vaults??[]).find(v=>v.document_version_id===doc.latest_version_id);
    const history=(events??[]).filter(e=>e.document_id===doc.id).slice(0,8);
    return <article className="workspace-section" key={doc.id} style={{marginBottom:"1rem"}}>
     <div className="workspace-section-heading"><div><p className="eyebrow">{categoryLabels[doc.category]??doc.category}</p><h2>{doc.title}</h2></div><span className="document-status">{statusLabels[doc.status]??doc.status}</span></div>
     <p><strong>{org?.name??"Organisation inconnue"}</strong> · {profile?.legal_name??"Profil légal non renseigné"} · {profile?.registration_country??"—"} · {profile?.registration_number??"—"}</p>\n     <div className="team-governance-note" style={{margin:"0.75rem 0"}}><strong>Évaluation de confiance : {trust?trustLabels[trust.assessment_status]??trust.assessment_status:"Pas encore calculée"}</strong><p>{trust?`${trust.completeness_percent}% de complétude · ${trust.evidence_accepted}/${trust.evidence_total} pièces acceptées · ${trust.evidence_blockers} blocage(s) · fournisseur : ${trust.provider_decision??"aucune décision"}`:"Le moteur recalculera automatiquement le dossier après le prochain changement du profil, des pièces ou du fournisseur."}</p>{trust?<code style={{overflowWrap:"anywhere"}}>SHA-256 : {trust.assessment_sha256}</code>:null}</div>
     {current?<div className="file-card" style={{alignItems:"flex-start"}}><span className="file-icon">DOC</span><div style={{minWidth:0,flex:1}}>
      <strong>Version {current.version_number} · {current.original_filename}</strong><p>{current.mime_type} · {(current.byte_size/1024).toFixed(0)} Ko · {new Date(current.created_at).toLocaleString("fr-FR")}</p>
      <code style={{display:"block",overflowWrap:"anywhere"}}>SHA-256 fichier : {current.checksum_sha256}</code>
      <a className="file-open" href={"/admin/verification/evidence/"+doc.id+"/"+current.id}>Ouvrir la pièce sécurisée ↗</a></div></div>:<p className="auth-error">Version courante introuvable. Aucune décision possible.</p>}
     {vault?<p className="field-hint">Evidence Vault scellé · {vault.snapshot_sha256}</p>:null}
     {current?<TrustReviewForm documentId={doc.id} versionId={current.id} status={doc.status}/>:null}
     {history.length?<div style={{marginTop:"1rem"}}><h3>Historique des décisions</h3><ol className="verification-steps">{history.map(e=><li key={e.id}><strong>{e.event_type}</strong><span>{new Date(e.created_at).toLocaleString("fr-FR")}</span>{typeof e.metadata.message==="string"?<span>{e.metadata.message}</span>:null}</li>)}</ol></div>:null}
    </article>;
   }):<div className="workspace-empty"><h2>Aucun dossier institutionnel.</h2><p>Les nouveaux dépôts apparaîtront ici dès leur enregistrement.</p></div>}</section>}
 </main>;
}
