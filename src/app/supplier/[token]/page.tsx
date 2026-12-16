import {createHash} from "node:crypto";
import {notFound} from "next/navigation";
import Link from "next/link";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {formatMinorAmount} from "@/lib/money";
import {SupplierResponseForm} from "../response-form";

export const dynamic="force-dynamic";
export const revalidate=0;
export const metadata={title:"Portail fournisseur | Pactora",robots:{index:false,follow:false,noarchive:true},referrer:"no-referrer"};
type PortalData={
 organization_name:string;supplier_name:string;expires_at:string;already_responded:boolean;
 order:{id:string;order_number:string;description:string;status:string;currency:string;issue_date:string;expected_date:string|null;subtotal_minor:string|number;tax_minor:string|number;total_minor:string|number;notes:string|null};
 lines:{description:string;quantity:string|number;received_quantity:string|number;unit_price_minor:string|number;tax_rate:string|number;line_total_minor:string|number}[];
 latest_response:null|{decision:string;message:string|null;proposed_delivery_date:string|null;submitted_at:string};
};
function date(value:string|null){if(!value)return"Non renseignée";return new Intl.DateTimeFormat("fr-FR",{dateStyle:"long"}).format(new Date(value+"T12:00:00"));}
export default async function SupplierPortalPage({params}:{params:Promise<{token:string}>}){
 const {token}=await params;
 if(!/^[0-9a-f]{64}$/.test(token))notFound();
 let payload:PortalData|null=null;
 try{
  const hash=createHash("sha256").update(token,"utf8").digest("hex");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.rpc("resolve_purchase_order_supplier_portal",{target_token_hash:hash});
  if(error||!data)notFound();
  payload=data as PortalData;
 }catch{notFound();}
 const status=payload.order.status==="received"?"Réceptionnée":payload.order.status==="partially_received"?"Partiellement réceptionnée":"Émise";
 return <main className="supplier-portal-page">
  <header className="supplier-portal-header"><Link href="/">PACTORA</Link><span>ESPACE FOURNISSEUR SÉCURISÉ</span></header>
  <article className="supplier-portal-card">
   <p className="eyebrow">COMMANDE FOURNISSEUR · {payload.order.order_number}</p>
   <h1>{payload.order.description}</h1>
   <p className="supplier-portal-intro">Bonjour {payload.supplier_name}, {payload.organization_name} vous transmet cette commande pour confirmation.</p>
   <div className="supplier-portal-meta"><div><small>Donneur d’ordre</small><strong>{payload.organization_name}</strong></div><div><small>Statut</small><strong>{status}</strong></div><div><small>Date de commande</small><strong>{date(payload.order.issue_date)}</strong></div><div><small>Livraison attendue</small><strong>{date(payload.order.expected_date)}</strong></div></div>
   <h2>Détail de la commande</h2>
   <div className="supplier-portal-table-wrap"><table className="supplier-portal-table"><thead><tr><th>Désignation</th><th>Quantité</th><th>Prix unitaire</th><th>Total</th></tr></thead><tbody>{payload.lines.map((line,index)=><tr key={index}><td>{line.description}<small>{Number(line.tax_rate).toLocaleString("fr-FR")} % de taxe</small></td><td>{Number(line.quantity).toLocaleString("fr-FR")}</td><td>{formatMinorAmount(BigInt(String(line.unit_price_minor)),payload.order.currency)}</td><td>{formatMinorAmount(BigInt(String(line.line_total_minor)),payload.order.currency)}</td></tr>)}</tbody></table></div>
   <div className="supplier-portal-total"><span>Sous-total : {formatMinorAmount(BigInt(String(payload.order.subtotal_minor)),payload.order.currency)}</span><span>Taxes : {formatMinorAmount(BigInt(String(payload.order.tax_minor)),payload.order.currency)}</span><strong>Total : {formatMinorAmount(BigInt(String(payload.order.total_minor)),payload.order.currency)}</strong></div>
   {payload.order.notes&&<section className="supplier-portal-notes"><h2>Notes et conditions</h2><p>{payload.order.notes}</p></section>}
   {payload.latest_response&&<section className="supplier-portal-last-response"><h2>Dernière réponse enregistrée</h2><strong>{payload.latest_response.decision==="accepted"?"Commande acceptée":payload.latest_response.decision==="declined"?"Commande déclinée":"Modification demandée"}</strong>{payload.latest_response.proposed_delivery_date&&<p>Date proposée : {date(payload.latest_response.proposed_delivery_date)}</p>}{payload.latest_response.message&&<p>{payload.latest_response.message}</p>}</section>}
   <section className="supplier-portal-answer"><h2>Répondre à la commande</h2>{payload.already_responded?<p className="auth-success" role="status">Votre réponse a déjà été enregistrée via ce lien sécurisé.</p>:<><p>Confirmez votre accord, déclinez la commande ou proposez une autre date de livraison.</p><SupplierResponseForm token={token}/></>}</section>
   <footer>Ce lien est personnel, limité dans le temps et peut être révoqué par le donneur d’ordre. Expiration : {new Intl.DateTimeFormat("fr-FR",{dateStyle:"long",timeStyle:"short"}).format(new Date(payload.expires_at))}.</footer>
  </article>
  <p className="supplier-portal-privacy">Ne transférez pas ce lien à une autre personne. Si vous pensez qu’il vous a été transmis par erreur, contactez l’organisation émettrice.</p>
 </main>;
}
