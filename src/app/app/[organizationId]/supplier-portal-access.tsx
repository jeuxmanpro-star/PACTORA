"use client";
import {useActionState,useEffect,useState} from "react";
import {createSupplierPortalLinkAction,revokeSupplierPortalLinksAction} from "./supplier-portal-actions";

type State={error?:string;success?:string;token?:string;revokedCount?:number};
export function SupplierPortalAccess({organizationId,purchaseOrderId}:{organizationId:string;purchaseOrderId:string}){
 const [created,createAction,creating]=useActionState(createSupplierPortalLinkAction,{});
 const [revoked,revokeAction,revoking]=useActionState(revokeSupplierPortalLinksAction,{});
 const [copied,setCopied]=useState(false);
 const [showLink,setShowLink]=useState(false);
 useEffect(()=>{if(created.token)setShowLink(true);},[created.token]);
 useEffect(()=>{if(revoked.revokedCount)setShowLink(false);},[revoked.revokedCount]);
 const url=created.token?"/supplier/"+created.token:"";
 return <details className="supplier-portal-access">
  <summary>Portail fournisseur sécurisé</summary>
  <p>Partagez cette commande avec le fournisseur via un lien individuel, révocable et valable jusqu’à 30 jours. Le fournisseur peut confirmer, décliner ou proposer une autre date.</p>
  <form action={createAction}>
   <input type="hidden" name="organizationId" value={organizationId}/>
   <input type="hidden" name="purchaseOrderId" value={purchaseOrderId}/>
   <label>Validité du lien<select name="validDays" defaultValue="14"><option value="7">7 jours</option><option value="14">14 jours</option><option value="30">30 jours</option></select></label>
   <button className="quiet-button" disabled={creating}>{creating?"Création…":"Créer / remplacer le lien fournisseur"}</button>
  </form>
  {created.error&&<p className="auth-error" role="alert">{created.error}</p>}
  {created.success&&<p className="auth-success" role="status">{created.success}</p>}
  {created.token&&showLink&&<div className="supplier-portal-link-result"><label>Lien à transmettre une seule fois<input readOnly value={url}/></label><button type="button" className="quiet-button" onClick={async()=>{try{await navigator.clipboard.writeText(window.location.origin+url);setCopied(true);}catch{setCopied(false);}}}>{copied?"Copié":"Copier le lien"}</button><p>Le secret brut n’est pas conservé par Pactora. Conservez ce lien et transmettez-le uniquement au fournisseur concerné.</p></div>}
  <form action={revokeAction}>
   <input type="hidden" name="organizationId" value={organizationId}/>
   <input type="hidden" name="purchaseOrderId" value={purchaseOrderId}/>
   <button className="quiet-button" disabled={revoking}>{revoking?"Révocation…":"Révoquer tous les liens actifs"}</button>
  </form>
  {revoked.error&&<p className="auth-error" role="alert">{revoked.error}</p>}
  {revoked.success&&<p className="auth-success" role="status">{revoked.success}</p>}
 </details>;
}

