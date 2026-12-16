"use client";
import {useActionState,useState} from "react";
import {createSupplierRfqPortalLinksAction,revokeSupplierRfqPortalLinksAction} from "./rfq-portal-actions";

type LinkItem={supplier_contact_id:string;supplier_name:string;token:string};
export function SupplierRfqPortalAccess({organizationId,rfqId,canManage}:{organizationId:string;rfqId:string;canManage:boolean}){
 const [created,createAction,creating]=useActionState(createSupplierRfqPortalLinksAction,{});
 const [revoked,revokeAction,revoking]=useActionState(revokeSupplierRfqPortalLinksAction,{});
 const [copied,setCopied]=useState<string|null>(null);
 if(!canManage)return null;
 return <section className="rfq-portal-access">
  <div className="rfq-portal-access-heading"><div><strong>Portail de dépôt des devis</strong><small>Chaque fournisseur reçoit un lien privé distinct, limité à 30 jours et révocable.</small></div></div>
  <form action={createAction} className="rfq-inline">
   <input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="rfqId" value={rfqId}/>
   <label>Validité des liens<select name="validDays" defaultValue="14"><option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option></select></label>
   <button className="quiet-button" disabled={creating}>{creating?"Génération…":"Générer les liens fournisseurs"}</button>
  </form>
  {created.error&&<p className="auth-error" role="alert">{created.error}</p>}
  {created.success&&<p className="auth-success" role="status">{created.success}</p>}
  {created.links&&created.links.length>0&&<div className="rfq-portal-links">{created.links.map(item=>{
   const href="/rfq/"+item.token;
   return <div className="rfq-portal-link" key={item.supplier_contact_id}><strong>{item.supplier_name}</strong><code>{href}</code><button type="button" className="quiet-button" onClick={async()=>{try{await navigator.clipboard.writeText(new URL(href,window.location.origin).toString());setCopied(item.supplier_contact_id);}catch{setCopied(null);}}}>{copied===item.supplier_contact_id?"Lien copié":"Copier le lien"}</button></div>;
  })}</div>}
  {created.links?.length===0&&<p className="rfq-response-state">Aucun nouveau lien : les fournisseurs ont déjà déposé leur offre.</p>}
  <form action={revokeAction} className="rfq-inline"><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="rfqId" value={rfqId}/><button className="quiet-button" disabled={revoking}>{revoking?"Révocation…":"Révoquer tous les liens actifs"}</button></form>
  {revoked.error&&<p className="auth-error" role="alert">{revoked.error}</p>}{revoked.success&&<p className="auth-success" role="status">{revoked.success}</p>}
 </section>;
}
