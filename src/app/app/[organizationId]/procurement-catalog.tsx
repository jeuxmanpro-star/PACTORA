"use client";
import {useActionState,useMemo,useState} from "react";
import {currencyFractionDigits} from "@/lib/money";
import {saveProcurementItemAction,saveSupplierItemOfferAction} from "./procurement-catalog-actions";
type Item={id:string;item_code:string;name:string;item_type:string;category:string|null;unit_of_measure:string;is_active:boolean};
type Supplier={id:string;display_name:string};
type Offer={id:string;item_id:string;supplier_contact_id:string;unit_of_measure:string;currency:string;unit_price_minor:number|string;minimum_order_quantity:number|string;lead_time_days:number|null;valid_from:string;valid_until:string|null;supplier_item_code:string|null};
function toMinor(s:string,d:number){const v=s.trim().replace(",","."),re=d===0?/^\d+$/:new RegExp("^\\d+(?:\\.\\d{1,"+d+"})?$");if(!re.test(v))return null;const [w,f=""]=v.split(".");const n=BigInt(w)*10n**BigInt(d)+BigInt((f+"0".repeat(d)).slice(0,d)||"0");return n<=BigInt(Number.MAX_SAFE_INTEGER)?Number(n):null;}
function money(v:number|string,c:string){const d=currencyFractionDigits(c);return new Intl.NumberFormat("fr-FR",{style:"currency",currency:c,maximumFractionDigits:d}).format(Number(v)/10**d);}
export function ProcurementCatalog({organizationId,currency,today,items,suppliers,offers,canManage}:{organizationId:string;currency:string;today:string;items:Item[];suppliers:Supplier[];offers:Offer[];canManage:boolean}){
 const [is,ia,ip]=useActionState(saveProcurementItemAction,{});const [os,oa,op]=useActionState(saveSupplierItemOfferAction,{});const [selected,setSelected]=useState(items[0]?.id??"");const [price,setPrice]=useState("");const [requestedQuantity,setRequestedQuantity]=useState("1");const d=currencyFractionDigits(currency);const minor=useMemo(()=>toMinor(price,d),[price,d]);const available=items.filter(x=>x.is_active);const quantity=Number(requestedQuantity);const visible=offers.filter(x=>x.item_id===selected);const eligible=visible.filter(x=>x.valid_from<=today&&(!x.valid_until||x.valid_until>=today)&&Number(x.minimum_order_quantity)<=quantity&&quantity>0&&Number.isFinite(quantity));const groups=new Map<string,Offer[]>();for(const o of eligible){const k=o.currency+"|"+o.unit_of_measure;groups.set(k,[...(groups.get(k)??[]),o]);}const recommendations=[...groups.entries()].map(([key,list])=>({key,offers:[...list].sort((a,b)=>Number(a.unit_price_minor)-Number(b.unit_price_minor)),fastest:[...list].filter(x=>x.lead_time_days!==null).sort((a,b)=>(a.lead_time_days??Infinity)-(b.lead_time_days??Infinity))[0]??null}));const supplier=(id:string)=>suppliers.find(x=>x.id===id)?.display_name??"Fournisseur";
 return <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">RÉFÉRENTIEL D'APPROVISIONNEMENT</p><h2>Catalogue articles & services</h2></div><span>{items.length} référence(s) · {offers.length} offre(s)</span></div>
 <p className="procurement-policy-note">Références internes, codes fournisseurs, tarifs par devise et unité, minimums de commande, délais et validité. Chaque évolution de prix est conservée.</p>
 {canManage&&<details className="contact-management supplier-profile-management"><summary>Ajouter un article ou un service</summary><form action={ia} className="contact-edit-form"><input type="hidden" name="organizationId" value={organizationId}/><div className="sales-form-grid"><label>Référence<input name="itemCode" required maxLength={64}/></label><label>Désignation<input name="name" required maxLength={180}/></label><label>Type<select name="itemType"><option value="product">Produit</option><option value="service">Service</option></select></label><label>Catégorie<input name="category" maxLength={100}/></label><label>Unité<input name="unitOfMeasure" required placeholder="pièce, kg, heure…"/></label></div><label>Description<textarea name="description" maxLength={1500} rows={2}/></label>{is.error&&<p className="auth-error">{is.error}</p>}{is.success&&<p className="auth-success">{is.success}</p>}<button className="quiet-button" disabled={ip}>Créer la référence</button></form></details>}
 <div className="workspace-create">
  <div className="sales-form-grid">
   <label>Comparer les offres
    <select value={selected} onChange={e=>setSelected(e.target.value)}>
     <option value="">Choisir un article</option>
     {available.map(i=><option key={i.id} value={i.id}>{i.item_code} · {i.name} ({i.unit_of_measure})</option>)}
    </select>
   </label>
   <label>Quantité à acheter
    <input type="number" min="0.001" step="0.001" value={requestedQuantity} onChange={e=>setRequestedQuantity(e.target.value)}/>
   </label>
  </div>
  {selected ? (
   visible.length ? (
    <>
     <p className="procurement-policy-note">Comparaison par devise et unité identiques ; les tarifs expirés et minimums incompatibles sont exclus.</p>
     {recommendations.length ? recommendations.map(g=>(
      <div className="procurement-order-list" key={g.key}>
       <h3>{g.key.replace("|"," · ")}</h3>
       {g.offers.map((o,i)=>(
        <article className="procurement-order-card" key={o.id}>
         <header>
          <div>
           <h3>{supplier(o.supplier_contact_id)} {i===0?<span className="procurement-status procurement-status-complete">Prix le plus bas</span>:null}</h3>
           <p>Minimum {o.minimum_order_quantity} · délai {o.lead_time_days??"—"} jours</p>
          </div>
          <strong>{money(o.unit_price_minor,o.currency)} / {o.unit_of_measure}</strong>
         </header>
         <p className="procurement-policy-note">Coût estimé pour {quantity.toLocaleString("fr-FR")} : {money(Math.round(Number(o.unit_price_minor)*quantity),o.currency)} · valide {o.valid_from}{o.valid_until?" au "+o.valid_until:""}</p>
        </article>
       ))}
       {g.fastest&&<p className="procurement-policy-note">Délai le plus court : {supplier(g.fastest.supplier_contact_id)} · {g.fastest.lead_time_days} jours.</p>}
      </div>
     )) : (
      <div className="workspace-empty"><h3>Aucune offre admissible pour cette quantité.</h3><p>Modifiez la quantité ou actualisez les minimums et dates des offres.</p></div>
     )}
    </>
   ) : (
    <div className="workspace-empty"><h3>Aucune offre pour cette référence.</h3><p>Enregistrez les prix proposés par vos fournisseurs.</p></div>
   )
  ) : null}
 </div>
 {canManage&&<details className="contact-management supplier-profile-management"><summary>Enregistrer ou actualiser une offre fournisseur</summary><form action={oa} className="contact-edit-form"><input type="hidden" name="organizationId" value={organizationId}/><div className="sales-form-grid"><label>Article<select name="itemId" required defaultValue={selected}><option value="">Choisir</option>{available.map(i=><option key={i.id} value={i.id}>{i.item_code} · {i.name}</option>)}</select></label><label>Fournisseur<select name="supplierContactId" required defaultValue=""><option value="">Choisir</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.display_name}</option>)}</select></label><label>Code fournisseur<input name="supplierItemCode" maxLength={100}/></label><label>Unité tarifée<input name="unitOfMeasure" required maxLength={32}/></label><label>Prix unitaire ({currency})<input value={price} onChange={e=>setPrice(e.target.value)} required inputMode="decimal"/><input type="hidden" name="unitPriceMinor" value={minor??""}/></label><label>Minimum de commande<input name="minimumOrderQuantity" type="number" min="0.001" step="0.001" defaultValue="1" required/></label><label>Délai (jours)<input name="leadTimeDays" type="number" min="0" max="3650"/></label><label>Devise<input name="currency" defaultValue={currency} maxLength={3} pattern="[A-Z]{3}" required/></label><label>Début validité<input name="validFrom" type="date" defaultValue={today} required/></label><label>Fin validité<input name="validUntil" type="date" min={today}/></label></div><label>Notes<textarea name="notes" rows={2} maxLength={1500}/></label>{os.error&&<p className="auth-error">{os.error}</p>}{os.success&&<p className="auth-success">{os.success}</p>}<button className="quiet-button" disabled={op||minor===null}>Enregistrer l'offre</button></form></details>}
 </section>;
}
