import {createHash} from "node:crypto";
import {notFound} from "next/navigation";
import Link from "next/link";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {SupplierRfqQuoteForm} from "../quote-form";
export const dynamic="force-dynamic";
export const revalidate=0;
export const metadata={title:"Consultation fournisseur | Pactora",robots:{index:false,follow:false,noarchive:true},referrer:"no-referrer"};
type PortalData={
 organization_name:string;supplier_name:string;expires_at:string;already_submitted:boolean;
 rfq:{id:string;number:string;title:string;description:string|null;currency:string;deadline:string|null;lines:{id:string;description:string;quantity:string|number;position:number}[]};
};
function date(value:string|null){return value?new Intl.DateTimeFormat("fr-FR",{dateStyle:"long"}).format(new Date(value+"T12:00:00")):"Non renseignée";}
export default async function SupplierRfqPortalPage({params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!/^[0-9a-f]{64}$/.test(token))notFound();
 let payload:PortalData|null=null;
 try{
  const hash=createHash("sha256").update(token,"utf8").digest("hex");
  const admin=createSupabaseAdminClient();
  const {data,error}=await admin.rpc("resolve_supplier_rfq_portal",{target_token_hash:hash});
  if(error||!data)notFound();payload=data as PortalData;
 }catch{notFound();}
 return <main className="supplier-rfq-page">
  <header className="supplier-rfq-header"><Link href="/">PACTORA</Link><span>PORTAIL FOURNISSEUR SÉCURISÉ</span></header>
  <article className="supplier-rfq-card">
   <p className="eyebrow">DEMANDE DE COTATION · {payload.rfq.number}</p>
   <h1>{payload.rfq.title}</h1>
   <p className="supplier-rfq-intro">Bonjour {payload.supplier_name}. {payload.organization_name} vous invite à remettre une offre pour cette consultation.</p>
   <div className="supplier-rfq-meta"><div><small>Organisation</small><strong>{payload.organization_name}</strong></div><div><small>Devise</small><strong>{payload.rfq.currency}</strong></div><div><small>Date limite</small><strong>{date(payload.rfq.deadline)}</strong></div></div>
   {payload.rfq.description&&<section className="supplier-rfq-description"><h2>Objet et exigences</h2><p>{payload.rfq.description}</p></section>}
   <section className="supplier-rfq-requested"><h2>Articles / prestations demandés</h2>{payload.rfq.lines.map(line=><div key={line.id}><span>{line.position}. {line.description}</span><strong>{Number(line.quantity).toLocaleString("fr-FR")}</strong></div>)}</section>
   <section className="supplier-rfq-answer"><h2>Votre proposition commerciale</h2>
    {payload.already_submitted?<p className="auth-success" role="status">Votre offre a déjà été transmise. Elle est enregistrée et ne peut plus être modifiée via ce lien.</p>:<SupplierRfqQuoteForm token={token} lines={payload.rfq.lines} currency={payload.rfq.currency}/>}
   </section>
   <footer>Ce lien est privé, limité dans le temps et révocable par l&apos;organisation. Expiration : {new Intl.DateTimeFormat("fr-FR",{dateStyle:"long",timeStyle:"short"}).format(new Date(payload.expires_at))}. Ne le transférez pas à une autre personne.</footer>
  </article>
 </main>;
}
