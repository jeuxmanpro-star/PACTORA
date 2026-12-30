"use client";

import { useState } from "react";
import styles from "./supplier-rfq-invitation-controls.module.css";

export function SupplierRfqInvitationControls({ organizationId, rfqId, supplierContactId, supplierName }:{
  organizationId:string; rfqId:string; supplierContactId:string; supplierName:string;
}) {
  const [expiryDays,setExpiryDays]=useState(14);
  const [url,setUrl]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  async function create() {
    setBusy(true); setError(""); setUrl("");
    try {
      const response=await fetch(`/api/organizations/${organizationId}/rfqs/${rfqId}/invitations`,{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({supplierContactId,expiryDays}),cache:"no-store",
      });
      const result=await response.json();
      if(!response.ok)throw new Error(result.error??"Invitation impossible.");
      setUrl(result.url);
    } catch(cause) { setError(cause instanceof Error?cause.message:"Invitation impossible."); }
    finally { setBusy(false); }
  }
  return <div className={styles.control}>
    <div><strong>Portail fournisseur</strong><small>{supplierName}</small></div>
    <select aria-label={`Validité de l’invitation pour ${supplierName}`} value={expiryDays} onChange={e=>setExpiryDays(Number(e.target.value))} disabled={busy}>
      <option value={1}>24 h</option><option value={7}>7 jours</option><option value={14}>14 jours</option><option value={30}>30 jours</option>
    </select>
    <button type="button" onClick={create} disabled={busy}>{busy?"Création…":"Créer le lien"}</button>
    {url&&<div className={styles.link}><input aria-label="Lien d’invitation" readOnly value={url} onFocus={e=>e.currentTarget.select()}/><button type="button" onClick={()=>void navigator.clipboard.writeText(url)}>Copier</button><p>Ce lien est affiché une seule fois. Transmettez-le au fournisseur par un canal sûr.</p></div>}
    {error&&<p className={styles.error} role="alert">{error}</p>}
  </div>;
}
