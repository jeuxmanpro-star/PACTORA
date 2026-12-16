"use client";
import {useActionState} from "react";
import {uploadInstitutionalEvidenceAction,type InstitutionalEvidenceState} from "./evidence-actions";
const initialState:InstitutionalEvidenceState={};
const labels:Record<string,string>={registration_certificate:"Certificat / registre de commerce",tax_registration:"Identification fiscale",proof_of_address:"Justificatif d’adresse",director_identity:"Identité du représentant légal",beneficial_ownership:"Déclaration des bénéficiaires effectifs",board_mandate:"Mandat / décision de nomination",operating_license:"Licence ou autorisation d’activité",other:"Autre pièce justificative"};
const statusLabels:Record<string,string>={uploaded:"Déposée",under_review:"En cours d’examen",accepted:"Acceptée",rejected:"Refusée",replacement_requested:"Remplacement demandé",expired:"Expirée"};
const eventLabels:Record<string,string>={uploaded:"Pièce déposée",replacement_uploaded:"Nouvelle version déposée",review_started:"Examen commencé",accepted:"Pièce acceptée",rejected:"Pièce refusée",replacement_requested:"Remplacement demandé",expired:"Pièce expirée",information_requested:"Informations complémentaires demandées"};
type EvidenceItem={id:string;category:string;title:string;status:string;latest_version_number:number;expires_at:string|null;created_at:string;
 versions:Array<{id:string;version_number:number;original_filename:string;mime_type:string;byte_size:number;checksum_sha256:string;created_at:string}>;
 events:Array<{id:string;event_type:string;metadata:Record<string,unknown>;created_at:string}>;
 vaults:Array<{id:string;document_version_id:string;snapshot_sha256:string;created_at:string}>};
export function InstitutionalEvidenceCenter({organizationId,documents,canUpload}:{organizationId:string;documents:EvidenceItem[];canUpload:boolean}){
 const [state,action,pending]=useActionState(uploadInstitutionalEvidenceAction,initialState);
 return <section className="workspace-section" style={{marginTop:"1.5rem"}}>
  <div className="workspace-section-heading"><div><p className="eyebrow">PACTORA / EVIDENCE CENTER</p><h2>Pièces justificatives institutionnelles</h2></div><span className="document-status">{documents.length} dossier(s)</span></div>
  <p className="field-hint">Stockage privé, versions immuables et historique des décisions. Une pièce déposée n’est pas encore validée.</p>
  {canUpload?<form action={action} className="sales-form" encType="multipart/form-data">
   <input type="hidden" name="organizationId" value={organizationId}/>
   <div className="sales-form-grid"><label>Nature de la pièce<select name="category" defaultValue="registration_certificate">{Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <label>Titre du dossier<input name="title" required minLength={2} maxLength={180} placeholder="Ex. RCCM — établissement principal"/></label></div>
   <label>Fichier (PDF, JPEG, PNG ou WebP · 15 Mio maximum)<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required/></label>
   {state.error&&<p className="auth-error" role="alert">{state.error}</p>}{state.success&&<p className="auth-success" role="status">{state.success}</p>}
   <button className="sales-submit" type="submit" disabled={pending}>{pending?"Dépôt sécurisé…":"Déposer la pièce"}</button>
  </form>:<p className="team-governance-note">Enregistrez d’abord le profil institutionnel pour ouvrir le dépôt sécurisé des pièces.</p>}
  <div className="file-list" style={{marginTop:"1.25rem"}}>{documents.length?documents.map(doc=><article className="file-card" key={doc.id} style={{alignItems:"flex-start"}}>
   <span className="file-icon">KYB</span><div style={{minWidth:0,flex:1}}><h3>{doc.title}</h3>
    <p>{labels[doc.category]??doc.category} · {statusLabels[doc.status]??doc.status} · {doc.latest_version_number} version(s)</p>
    {doc.expires_at&&<p>Expiration : {new Date(doc.expires_at+"T00:00:00").toLocaleDateString("fr-FR")}</p>}
    {doc.versions.map(v=><div key={v.id} style={{marginTop:".55rem"}}><p>V{v.version_number} · {v.original_filename} · {(v.byte_size/1024).toFixed(0)} Ko · {new Date(v.created_at).toLocaleDateString("fr-FR")}</p>
     <code style={{display:"block",overflowWrap:"anywhere"}}>SHA-256 : {v.checksum_sha256}</code>
     <a className="file-open" href={"/app/"+organizationId+"/verification/evidence/"+doc.id+"/"+v.id}>Télécharger la pièce ↗</a>
     {doc.vaults.filter(x=>x.document_version_id===v.id).map(vault=><div key={vault.id} className="team-governance-note" style={{marginTop:".5rem"}}>
      <strong>Evidence Vault scellé</strong><p>{new Date(vault.created_at).toLocaleString("fr-FR")}</p>
      <code style={{overflowWrap:"anywhere"}}>SHA-256 snapshot : {vault.snapshot_sha256}</code><p><a className="file-open" href={"/app/"+organizationId+"/verification/evidence-vault/"+vault.id}>Exporter et vérifier le dossier JSON ↗</a></p>
     </div>)}
    </div>)}
    {doc.events.length?<ol className="verification-steps" style={{marginTop:".8rem"}}>{doc.events.map(e=><li key={e.id}><strong>{eventLabels[e.event_type]??e.event_type}</strong>
     <span>{new Date(e.created_at).toLocaleString("fr-FR",{dateStyle:"medium",timeStyle:"short"})}</span>
     {typeof e.metadata.reason_code==="string"&&<span>Motif : {e.metadata.reason_code}</span>}
     {typeof e.metadata.message==="string"&&<span>{e.metadata.message}</span>}</li>)}</ol>:null}
    {canUpload&&["replacement_requested","rejected","expired","uploaded"].includes(doc.status)&&<form action={action} className="sales-form" encType="multipart/form-data" style={{marginTop:".8rem"}}>
     <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="category" value={doc.category}/>
     <input type="hidden" name="title" value={doc.title}/><input type="hidden" name="documentId" value={doc.id}/>
     <label>Remplacer par une nouvelle version<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required/></label>
     <button className="quiet-button" type="submit" disabled={pending}>Déposer une nouvelle version</button>
    </form>}
   </div></article>):<div className="workspace-empty"><h3>Aucune pièce déposée.</h3><p>Ajoutez uniquement les justificatifs nécessaires à l’examen de votre organisation.</p></div>}</div>
  <p className="field-hint">Les statuts « acceptée », « refusée » et « remplacement demandé » sont réservés à la revue de la plateforme. Les administrateurs ne peuvent pas s’auto-approuver.</p>
 </section>;
}
