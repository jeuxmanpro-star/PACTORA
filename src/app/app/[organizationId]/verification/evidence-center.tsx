"use client";

import { useActionState } from "react";
import { uploadInstitutionalEvidenceAction, type InstitutionalEvidenceState } from "./evidence-actions";

const initialState: InstitutionalEvidenceState = {};
const labels: Record<string,string> = {
  registration_certificate:"Certificat / registre de commerce",
  tax_registration:"Identification fiscale",
  proof_of_address:"Justificatif d’adresse",
  director_identity:"Identité du représentant légal",
  beneficial_ownership:"Déclaration des bénéficiaires effectifs",
  board_mandate:"Mandat / décision de nomination",
  operating_license:"Licence ou autorisation d’activité",
  other:"Autre pièce justificative",
};
const statusLabels: Record<string,string> = {
  uploaded:"Déposée",under_review:"En cours d’examen",accepted:"Acceptée",
  rejected:"Refusée",replacement_requested:"Remplacement demandé",expired:"Expirée",
};

type EvidenceItem = {
  id:string; category:string; title:string; status:string; latest_version_number:number;
  expires_at:string|null; created_at:string;
  versions:Array<{id:string;version_number:number;original_filename:string;mime_type:string;byte_size:number;checksum_sha256:string;created_at:string}>;
};

export function InstitutionalEvidenceCenter({organizationId,documents}:{organizationId:string;documents:EvidenceItem[]}) {
  const [state,action,pending] = useActionState(uploadInstitutionalEvidenceAction,initialState);
  return <section className="workspace-section" style={{marginTop:"1.5rem"}}>
    <div className="workspace-section-heading">
      <div><p className="eyebrow">PACTORA / EVIDENCE CENTER</p><h2>Pièces justificatives institutionnelles</h2></div>
      <span className="document-status">{documents.length} dossier(s)</span>
    </div>
    <p className="field-hint">Les pièces sont stockées dans un espace privé. Chaque remplacement crée une nouvelle version ; les anciennes empreintes et traces restent consultables par les administrateurs.</p>
    <form action={action} className="sales-form" encType="multipart/form-data">
      <input type="hidden" name="organizationId" value={organizationId}/>
      <div className="sales-form-grid">
        <label>Nature de la pièce<select name="category" defaultValue="registration_certificate">
          {Object.entries(labels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Titre du dossier<input name="title" required minLength={2} maxLength={180} placeholder="Ex. RCCM — établissement principal"/></label>
      </div>
      <label>Fichier (PDF, JPEG, PNG ou WebP · 15 Mio maximum)<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" required/></label>
      {state.error&&<p className="auth-error" role="alert">{state.error}</p>}
      {state.success&&<p className="auth-success" role="status">{state.success}</p>}
      <button className="sales-submit" type="submit" disabled={pending}>{pending?"Dépôt sécurisé…":"Déposer la pièce"}</button>
    </form>
    <div className="file-list" style={{marginTop:"1.25rem"}}>
      {documents.length ? documents.map(doc=><article className="file-card" key={doc.id} style={{alignItems:"flex-start"}}>
        <span className="file-icon">KYB</span>
        <div style={{minWidth:0,flex:1}}>
          <h3>{doc.title}</h3>
          <p>{labels[doc.category]??doc.category} · {statusLabels[doc.status]??doc.status} · {doc.latest_version_number} version(s)</p>
          {doc.expires_at&&<p>Expiration : {new Date(doc.expires_at+"T00:00:00").toLocaleDateString("fr-FR")}</p>}
          {doc.versions.map(version=><div key={version.id} style={{marginTop:".55rem"}}>
            <p>V{version.version_number} · {version.original_filename} · {(version.byte_size/1024).toFixed(0)} Ko · {new Date(version.created_at).toLocaleDateString("fr-FR")}</p>
            <code style={{display:"block",overflowWrap:"anywhere"}}>SHA-256 : {version.checksum_sha256}</code>
            <a className="file-open" href={"/app/"+organizationId+"/verification/evidence/"+doc.id+"/"+version.id}>Télécharger la pièce ↗</a>
          </div>)}
          {["replacement_requested","rejected","expired","uploaded"].includes(doc.status)&&<form action={action} className="sales-form" encType="multipart/form-data" style={{marginTop:".8rem"}}>
            <input type="hidden" name="organizationId" value={organizationId}/>
            <input type="hidden" name="category" value={doc.category}/>
            <input type="hidden" name="title" value={doc.title}/>
            <input type="hidden" name="documentId" value={doc.id}/>
            <label>Remplacer par une nouvelle version<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" required/></label>
            <button className="quiet-button" type="submit" disabled={pending}>Déposer une nouvelle version</button>
          </form>}
        </div>
      </article>) : <div className="workspace-empty"><h3>Aucune pièce déposée.</h3><p>Commencez par ajouter les justificatifs strictement nécessaires à votre activité.</p></div>}
    </div>
    <p className="field-hint">Les statuts « acceptée », « refusée » et « remplacement demandé » sont réservés au processus de revue de la plateforme. Le dépôt par un administrateur ne vaut jamais validation.</p>
  </section>;
}
