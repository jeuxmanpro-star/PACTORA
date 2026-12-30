import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import { WorkspaceModuleRail } from "@/app/app/workspace-module-rail";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {formatMinorAmount} from "@/lib/money";
import {recordPromise,recordDispute,resolveFollowup,recordReminder} from "./actions";
import "./receivables.css";
export const dynamic="force-dynamic";
type Doc={id:string;document_number:string;contact_id:string|null;issue_date:string;due_date:string|null;total_minor:number|string;currency:string;status:string};
type Followup={id:string;sales_document_id:string;followup_type:string;promise_date:string|null;promise_amount_minor:number|string|null;reason:string|null;channel:string|null;created_at:string;resolved_at:string|null};
type AmountRow={ [key:string]: string | number | undefined; amount_minor?: number | string; total_minor?: number | string };
type Contact={id:string;display_name:string|null;email:string|null;phone:string|null};
export default async function ReceivablesPage({params}:{params:Promise<{organizationId:string}>}) {
 const {organizationId}=await params; let supabase;try{supabase=await createSupabaseServerClient()}catch{redirect("/auth/sign-in")}
 const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
 const {data:membership}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();
 if(membership?.status!=="active"||!["owner","admin","manager"].includes(membership.role))notFound();
 const {data:org}=await supabase.from("organizations").select("id,name,currency_code,timezone").eq("id",organizationId).maybeSingle();if(!org)notFound();
 const {data:docs,error}=await supabase.from("sales_documents").select("id,document_number,contact_id,issue_date,due_date,total_minor,currency,status").eq("organization_id",organizationId).eq("document_type","invoice").in("status",["sent","accepted","partially_paid","overdue"]).order("due_date",{ascending:true}).limit(2000);
 if(error) return <WorkspaceShell organizationId={organizationId} organizationName={org.name} active="receivables" canManageFinance><main className="workspace-content"><p className="auth-error">Les créances ne peuvent pas être chargées.</p></main></WorkspaceShell>;
 const invoices=(docs??[]) as Doc[];const ids=invoices.map(d=>d.id);const contactIds=[...new Set(invoices.map(d=>d.contact_id).filter(Boolean) as string[])];
 const [{data:payments},{data:credits},{data:contacts},{data:followups,error:followupError}]=await Promise.all([
 ids.length?supabase.from("sales_payments").select("sales_document_id,amount_minor").eq("organization_id",organizationId).in("sales_document_id",ids):Promise.resolve({data:[]}),
 ids.length?supabase.from("sales_documents").select("credited_invoice_id,total_minor").eq("organization_id",organizationId).eq("document_type","credit_note").eq("status","sent").in("credited_invoice_id",ids):Promise.resolve({data:[]}),
 contactIds.length?supabase.from("business_contacts").select("id,display_name,email,phone").eq("organization_id",organizationId).in("id",contactIds):Promise.resolve({data:[]}),
 ids.length?supabase.from("receivable_followups").select("id,sales_document_id,followup_type,promise_date,promise_amount_minor,reason,channel,created_at,resolved_at").eq("organization_id",organizationId).in("sales_document_id",ids).order("created_at",{ascending:false}):Promise.resolve({data:[],error:null})
 ]);
 const sum=(rows:AmountRow[],key:string)=>{const m=new Map<string,bigint>();for(const r of rows)m.set(String(r[key]??""),(m.get(String(r[key]??""))??0n)+BigInt(String(r.amount_minor??r.total_minor??0)));return m};
 const paid=sum(payments??[],"sales_document_id"),credited=sum(credits??[],"credited_invoice_id");
 const contactMap=new Map(((contacts??[]) as Contact[]).map(c=>[c.id,c]));
 const follow=(followups??[]) as Followup[];
 const active=follow.filter(f=>!f.resolved_at);
 const latestByDoc=new Map<string,Followup>();for(const f of active){if(!latestByDoc.has(f.sales_document_id))latestByDoc.set(f.sales_document_id,f)}
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:org.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const today=`${parts.find(p=>p.type==="year")?.value}-${parts.find(p=>p.type==="month")?.value}-${parts.find(p=>p.type==="day")?.value}`;
 const now=new Date(today+"T12:00:00");
 const rows=invoices.map(d=>{const due=d.due_date??d.issue_date;const outstanding=BigInt(String(d.total_minor))-(paid.get(d.id)??0n)-(credited.get(d.id)??0n);const days=Math.max(0,Math.floor((now.getTime()-new Date(due+"T12:00:00").getTime())/86400000));const followup=latestByDoc.get(d.id);return {...d,due,outstanding,days,contact:contactMap.get(d.contact_id??""),followup,disputed:followup?.followup_type==="dispute",promise:followup?.followup_type==="promise"} }).filter(r=>r.outstanding>0n&&r.currency===org.currency_code);
 const buckets=[0n,0n,0n,0n,0n];let total=0n;for(const r of rows){if(r.disputed)continue;total+=r.outstanding;if(r.days===0)buckets[0]+=r.outstanding;else if(r.days<=30)buckets[1]+=r.outstanding;else if(r.days<=60)buckets[2]+=r.outstanding;else if(r.days<=90)buckets[3]+=r.outstanding;else buckets[4]+=r.outstanding;}
 const overdue=rows.filter(r=>r.days>0&&!r.disputed).reduce((s,r)=>s+r.outstanding,0n);
 const customers=new Set(rows.map(r=>r.contact?.id).filter(Boolean)).size;
 return <WorkspaceShell organizationId={organizationId} organizationName={org.name} active="receivables" canManageFinance canManageTeam={["owner","admin"].includes(membership.role)} canViewAudit={["owner","admin"].includes(membership.role)}>
 <main className="workspace-content receivables-page">
      <WorkspaceModuleRail organizationId={organizationId} active="billing" showOperations={["owner","admin"].includes(membership.role)} />
 <section className="workspace-intro"><p className="eyebrow">CYCLE CLIENT / CRÉDIT & RECOUVREMENT</p><h1>Créances & relances.</h1><p>Identifiez les factures à encaisser, priorisez les retards, consignez les échanges et formalisez les promesses de paiement.</p><div className="receivables-shortcuts"><Link href={`/app/${organizationId}/cash`}>Trésorerie ↗</Link><Link href={`/app/${organizationId}/analytics`}>Analyses ↗</Link></div></section>
 {followupError&&<p className="auth-error">L’historique des relances est indisponible. Les factures restent consultables.</p>}
 <section className="receivables-kpis"><article><small>ENCOURS CLIENTS</small><strong>{formatMinorAmount(total,org.currency_code)}</strong><span>{rows.length} facture(s) · {customers} client(s)</span></article><article><small>EN RETARD</small><strong>{formatMinorAmount(overdue,org.currency_code)}</strong><span>Hors factures en litige</span></article><article><small>À ÉCHÉANCE</small><strong>{formatMinorAmount(buckets[0],org.currency_code)}</strong><span>Non échues</span></article><article><small>PROMESSES ACTIVES</small><strong>{active.filter(f=>f.followup_type==="promise").length}</strong><span>À suivre</span></article></section>
 <section className="receivables-aging"><div className="receivables-section-title"><div><p className="eyebrow">BALANCE ÂGÉE</p><h2>Ancienneté des créances</h2></div><span>Devise : {org.currency_code}</span></div><div className="receivables-aging-grid">{["Non échues","1–30 jours","31–60 jours","61–90 jours","+ de 90 jours"].map((label,i)=><article key={label}><span>{label}</span><strong>{formatMinorAmount(buckets[i],org.currency_code)}</strong><i style={{width:(total>0n?Number(buckets[i]*10000n/total)/100:0)+"%"}}/></article>)}</div></section>
 <section className="receivables-list-section"><div className="receivables-section-title"><div><p className="eyebrow">PLAN DE RECOUVREMENT</p><h2>Factures ouvertes</h2></div><span className="receivables-print-hint">Vue imprimable · Ctrl/Cmd + P</span></div>
 <div className="receivables-table-wrap"><table className="receivables-table"><thead><tr><th>Client / Facture</th><th>Échéance</th><th>Retard</th><th>Solde dû</th><th>Suivi</th><th>Actions</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td><strong>{r.contact?.display_name??"Client non renseigné"}</strong><span>{r.document_number}</span></td><td>{r.due_date??"Non définie"}</td><td><span className={r.days>0?"receivables-late":"receivables-current"}>{r.days>0?r.days+" j":"À jour"}</span></td><td><strong>{formatMinorAmount(r.outstanding,r.currency)}</strong></td><td>{r.disputed?<span className="receivables-tag is-dispute">Litige</span>:r.promise?<span className="receivables-tag is-promise">Promesse · {r.followup?.promise_date}</span>:r.days>0?<span className="receivables-tag is-late">Relance à étudier</span>:<span className="receivables-tag">En attente</span>}</td><td><details className="receivables-actions"><summary>Gérer</summary><div className="receivables-action-panel">
 <a href={r.contact?.email?`mailto:${encodeURIComponent(r.contact.email)}?subject=${encodeURIComponent("Rappel de paiement – "+r.document_number)}&body=${encodeURIComponent("Bonjour "+(r.contact.display_name??"")+",\\n\\nSauf erreur de notre part, la facture "+r.document_number+" présente un solde dû de "+formatMinorAmount(r.outstanding,r.currency)+". Merci de nous confirmer votre date de règlement.\\n\\nCordialement.")}`:"#"}>Préparer un e-mail</a>
 <form action={recordReminder}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="documentId" value={r.id}/><select name="channel" defaultValue="phone"><option value="phone">Appel téléphonique</option><option value="email">E-mail</option><option value="whatsapp">WhatsApp</option><option value="letter">Courrier</option><option value="in_person">En personne</option></select><button>Consigner une relance</button></form>
 <form action={recordPromise}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="documentId" value={r.id}/><label>Date promise<input type="date" name="promiseDate" required min={today} defaultValue={today}/></label><label>Montant promis (unités mineures de {org.currency_code})<input type="number" name="amountMinor" min="1" max={r.outstanding.toString()} defaultValue={r.outstanding.toString()} required/></label><label>Note<input name="reason" maxLength={2000} placeholder="Engagement du client…"/></label><button>Enregistrer la promesse</button></form>
 <form action={recordDispute}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="documentId" value={r.id}/><label>Motif du litige<input name="reason" minLength={3} maxLength={2000} required placeholder="Décrire le désaccord"/></label><button>Signaler un litige</button></form>
 {r.followup&&<form action={resolveFollowup}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="followupId" value={r.followup.id}/><button>Clôturer le suivi actif</button></form>}
 </div></details></td></tr>)}</tbody></table></div>
 {rows.length===0&&<div className="workspace-empty"><h3>Aucune créance ouverte.</h3><p>Les factures émises et non soldées apparaîtront ici.</p></div>}
 </section>
 <section className="receivables-history"><div className="receivables-section-title"><div><p className="eyebrow">JOURNAL DE RELATION CLIENT</p><h2>Dernières actions de suivi</h2></div><span>{follow.length} événement(s)</span></div>{follow.slice(0,12).map(f=><article key={f.id}><div><strong>{f.followup_type==="promise"?"Promesse de paiement":f.followup_type==="dispute"?"Litige signalé":"Relance consignée"}</strong><span>{invoices.find(d=>d.id===f.sales_document_id)?.document_number??"Facture"}</span></div><p>{f.promise_date??f.reason??f.channel??"—"}</p><small>{new Date(f.created_at).toLocaleDateString("fr-FR")}{f.resolved_at?" · Clôturé":""}</small></article>)}</section>
 <p className="receivables-disclaimer">Les relances sont consignées dans PACTORA, mais aucun e-mail, SMS ou message WhatsApp n’est envoyé automatiquement à ce stade. Le lien e-mail ouvre le logiciel de messagerie de l’utilisateur. Les soldes sont calculés à partir des paiements, remboursements et avoirs enregistrés.</p>
 </main></WorkspaceShell>;
}
