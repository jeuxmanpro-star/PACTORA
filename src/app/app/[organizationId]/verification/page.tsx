import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {InstitutionalVerificationForm} from "../institutional-verification-form";
import {InstitutionalEvidenceCenter} from "./evidence-center";
import {InstitutionalTrustEngine} from "./trust-engine";
export const dynamic="force-dynamic";
export default async function InstitutionalVerificationPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;let supabase;
 try{supabase=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await supabase.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status")
  .eq("organization_id",organizationId).eq("user_id",auth.user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin"].includes(membership.role))notFound();
 const [{data:organization},{data:profile,error},{data:providerEvents},{data:evidenceDocuments,error:evidenceError},{data:latestAssessment}]=await Promise.all([
  supabase.from("organizations").select("id,name").eq("id",organizationId).maybeSingle(),
  supabase.from("organization_verification_profiles").select("legal_name,entity_type,registration_country,registration_number,tax_identifier,registered_address,contact_email,contact_phone,website_url,verification_status").eq("organization_id",organizationId).maybeSingle(),
  supabase.from("organization_verification_provider_events").select("id,provider_key,provider_event_id,decision,assurance_level,reason_code,checked_at,evidence_sha256,received_at").eq("organization_id",organizationId).order("received_at",{ascending:false}).limit(20),
  supabase.from("organization_verification_documents").select("id,category,title,status,latest_version_number,expires_at,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}),
  supabase.from("organization_trust_assessments").select("assessment_status,completeness_percent,evidence_total,evidence_accepted,provider_decision,blockers,assessment_sha256,assessed_at").eq("organization_id",organizationId).order("assessed_at",{ascending:false}).limit(1).maybeSingle(),
 ]);
 if(!organization)notFound();
 const evidenceIds=(evidenceDocuments??[]).map(doc=>doc.id);
 const [{data:evidenceVersions},{data:evidenceEvents},{data:evidenceVaults}]=evidenceIds.length?await Promise.all([
  supabase.from("organization_verification_document_versions").select("id,document_id,version_number,original_filename,mime_type,byte_size,checksum_sha256,created_at").eq("organization_id",organizationId).in("document_id",evidenceIds).order("version_number",{ascending:false}),
  supabase.from("organization_verification_document_events").select("id,document_id,version_id,event_type,metadata,created_at").eq("organization_id",organizationId).in("document_id",evidenceIds).order("created_at",{ascending:false}),
  supabase.from("organization_verification_evidence_vaults").select("id,document_id,document_version_id,snapshot_sha256,created_at").eq("organization_id",organizationId).in("document_id",evidenceIds).order("created_at",{ascending:false}),
 ]):[{data:[]},{data:[]},{data:[]}];
 const evidenceItems=(evidenceDocuments??[]).map(doc=>({...doc,
  versions:(evidenceVersions??[]).filter(v=>v.document_id===doc.id),
  events:(evidenceEvents??[]).filter(e=>e.document_id===doc.id),
  vaults:(evidenceVaults??[]).filter(v=>v.document_id===doc.id),
 }));
 return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="verification" canManageTeam canViewAudit canManageFinance>
  <main className="workspace-content">
   <section className="workspace-intro"><p className="eyebrow">PACTORA / INSTITUTIONAL TRUST</p><h1>Identité institutionnelle.</h1>
    <p>Centralisez l’identité légale de votre organisation et préparez les contrôles de confiance.</p></section>
   <InstitutionalTrustEngine organizationId={organizationId} assessment={latestAssessment??null}/>
   {error?<div className="workspace-empty"><h3>Le module n’est pas encore disponible.</h3><p>Vérifiez que la migration d’identité institutionnelle est appliquée.</p></div>:<>
    <InstitutionalVerificationForm organizationId={organizationId} profile={profile??null} canEdit/>
    {!evidenceError?<InstitutionalEvidenceCenter organizationId={organizationId} canUpload={Boolean(profile)} documents={evidenceItems}/>:<section className="workspace-section"><h2>Centre de pièces indisponible</h2><p>Appliquez la migration Institutional Evidence Center pour activer le dépôt privé.</p></section>}
    <section className="workspace-section" style={{marginTop:"1.5rem"}}>
     <div className="workspace-section-heading"><div><p className="eyebrow">JOURNAL DE CONFIANCE</p><h2>Décisions des contrôles externes</h2></div><span className="document-status">{providerEvents?.length??0} événement(s)</span></div>
     {providerEvents?.length?<ol className="verification-steps">{providerEvents.map(event=><li key={event.id}>
      <strong>{event.decision==="verified"?"Vérification acceptée":event.decision==="rejected"?"Vérification refusée":"Informations complémentaires requises"}</strong>
      <span>{event.provider_key} · Niveau : {event.assurance_level} · Contrôle : {new Date(event.checked_at).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"})}</span>
      {event.reason_code?<span>Code de motif : {event.reason_code}</span>:null}<span>Référence : {event.provider_event_id}</span>
      <code style={{overflowWrap:"anywhere"}}>SHA-256 attestation : {event.evidence_sha256}</code>
     </li>)}</ol>:<p>Aucune décision externe authentifiée enregistrée pour le moment.</p>}
     <p className="field-hint">Les événements sont conservés en append-only. Les données brutes et documents d’identité ne sont pas exposés dans ce journal.</p>
    </section>
   </>}
  </main>
 </WorkspaceShell>;
}
