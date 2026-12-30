import {createHash} from "node:crypto";
import {notFound} from "next/navigation";
import Link from "next/link";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {formatMinorAmount} from "@/lib/money";
import {SupplierClaimResponseForm} from "../../claim-response-form";
export const dynamic="force-dynamic";
export const revalidate=0;
export const metadata={title:"Réclamation fournisseur | Pactora",robots:{index:false,follow:false,noarchive:true},referrer:"no-referrer"};
type Payload={
 organization_name:string;supplier_name:string;
 claim:{id:string;claim_number:string;category:string;severity:string;requested_resolution:string;subject:string;description:string;status:string;requested_amount_minor:number|string|null;currency:string;response_due_at:string|null};
 order:{order_number:string;description:string};
 already_responded:boolean;
 latest_response:null|{decision:string;proposed_resolution:string|null;proposed_amount_minor:number|string|null;message:string|null;submitted_at:string};
};
const categories:Record<string,string>={short_delivery:"Livraison incomplète",damaged_goods:"Marchandise endommagée",quality_rejection:"Rejet qualité",pricing:"Écart de prix",documentation:"Documents manquants",other:"Autre"};
const resolutions:Record<string,string>={replacement_goods:"Remplacement des marchandises",supplier_credit_note:"Avoir fournisseur",refund:"Remboursement",price_correction:"Correction du prix",written_explanation:"Explication écrite"};
export default async function SupplierClaimPortalPage({params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!/^[0-9a-f]{64}$/.test(token))notFound();
 let payload:Payload|null=null;
 try{
  const hash=createHash("sha256").update(token,"utf8").digest("hex");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.rpc("resolve_purchase_order_supplier_claim_portal",{target_token_hash:hash});
  if(error||!data)notFound();payload=data as Payload;
 }catch{notFound();}
 return <main className="supplier-portal-page">
  <header className="supplier-portal-header"><Link href="/">PACTORA</Link><span>ESPACE FOURNISSEUR SÉCURISÉ</span></header>
  <article className="supplier-portal-card supplier-claim-portal-card">
   <p className="eyebrow">RÉCLAMATION FOURNISSEUR · {payload.claim.claim_number}</p>
   <h1>{payload.claim.subject}</h1>
   <p className="supplier-portal-intro">Bonjour {payload.supplier_name}, {payload.organization_name} vous demande de répondre au dossier lié à la commande {payload.order.order_number}.</p>
   <div className="supplier-portal-meta"><div><small>Type</small><strong>{categories[payload.claim.category]??payload.claim.category}</strong></div><div><small>Priorité</small><strong>{payload.claim.severity}</strong></div><div><small>Solution demandée</small><strong>{resolutions[payload.claim.requested_resolution]??payload.claim.requested_resolution}</strong></div></div>
   <section className="supplier-claim-public-description"><h2>Constat transmis</h2><p>{payload.claim.description}</p>{payload.claim.requested_amount_minor!==null&&<strong>Montant demandé : {formatMinorAmount(BigInt(String(payload.claim.requested_amount_minor)),payload.claim.currency)}</strong>}{payload.claim.response_due_at&&<p>Réponse attendue avant le {new Intl.DateTimeFormat("fr-FR",{dateStyle:"long"}).format(new Date(payload.claim.response_due_at))}.</p>}</section>
   {payload.latest_response&&<section className="supplier-portal-last-response"><h2>Réponse déjà enregistrée</h2><p>{payload.latest_response.decision==="accept_claim"?"Réclamation acceptée":payload.latest_response.decision==="contest_claim"?"Réclamation contestée":"Proposition de résolution"}</p>{payload.latest_response.proposed_resolution&&<p>{resolutions[payload.latest_response.proposed_resolution]??payload.latest_response.proposed_resolution}</p>}{payload.latest_response.message&&<p>{payload.latest_response.message}</p>}</section>}
   <section className="supplier-portal-answer"><h2>Votre réponse</h2>{payload.already_responded?<p className="auth-success" role="status">Une réponse a déjà été enregistrée avec ce lien sécurisé.</p>:<><p>Confirmez votre accord, contestez les faits ou proposez une résolution. Votre réponse sera conservée dans l&apos;historique.</p><SupplierClaimResponseForm token={token}/></>}</section>
   <footer>Ce lien est personnel, limité dans le temps et révocable. Ne le transférez pas à une personne non autorisée.</footer>
  </article>
  <p className="supplier-portal-privacy">Si ce dossier ne vous concerne pas, contactez l&apos;organisation émettrice.</p>
 </main>;
}
