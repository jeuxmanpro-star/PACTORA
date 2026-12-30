import Link from "next/link";
import {notFound,redirect} from "next/navigation";
import {WorkspaceShell} from "@/app/app/workspace-shell";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {formatMinorAmount} from "@/lib/money";
import {calculateCrmPipelineTotals, sumCrmStageAmountsByCurrency} from "@/lib/crm-pipeline-math";
import {createOpportunity,moveOpportunity,createCrmActivity,completeCrmActivity} from "./actions";
import "./crm.css";
export const dynamic="force-dynamic";
const stages=[{id:"lead",label:"Prospect",tone:"lead"},{id:"qualified",label:"Qualifié",tone:"qualified"},{id:"proposal",label:"Proposition",tone:"proposal"},{id:"negotiation",label:"Négociation",tone:"negotiation"},{id:"won",label:"Gagné",tone:"won"},{id:"lost",label:"Perdu",tone:"lost"}];
function CrmActivityIcon({ type }: { type: string }) {
  const common = {
    viewBox: "0 0 24 24",
    width: 16,
    height: 16,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (type === "call") return <svg {...common}><path d="M7 3H5.5A2.5 2.5 0 0 0 3 5.5C3 14.1 9.9 21 18.5 21A2.5 2.5 0 0 0 21 18.5V17a2 2 0 0 0-1.6-2l-2.4-.5a2 2 0 0 0-2 .7l-.8 1a13 13 0 0 1-6.4-6.4l1-.8a2 2 0 0 0 .7-2L9 4.6A2 2 0 0 0 7 3Z" /></svg>;
  if (type === "meeting") return <svg {...common}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 9h18M12 13v3l2 1" /></svg>;
  if (type === "task") return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></svg>;
  if (type === "email") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
  return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M8 12h8" /></svg>;
}

export default async function CrmPage({params}:{params:Promise<{organizationId:string}>}){
 const {organizationId}=await params;const supabase=await createSupabaseServerClient();const {data:{user}}=await supabase.auth.getUser();if(!user)redirect("/auth/sign-in");
 const {data:m}=await supabase.from("organization_memberships").select("role,status").eq("organization_id",organizationId).eq("user_id",user.id).maybeSingle();if(m?.status!=="active"||!["owner","admin","manager"].includes(m.role))notFound();
 const {data:org}=await supabase.from("organizations").select("name,currency_code").eq("id",organizationId).maybeSingle();if(!org)notFound();
 const [{data:contacts},{data:opportunities,error},{data:activities}]=await Promise.all([
 supabase.from("business_contacts").select("id,display_name,email,phone,kind").eq("organization_id",organizationId).is("archived_at",null).order("display_name").limit(1000),
 supabase.from("crm_opportunities").select("id,contact_id,title,description,stage,amount_minor,currency_code,probability,expected_close_date,source,created_at").eq("organization_id",organizationId).order("updated_at",{ascending:false}).limit(1000),
 supabase.from("crm_activities").select("id,contact_id,opportunity_id,activity_type,title,details,due_at,completed_at,created_at").eq("organization_id",organizationId).order("created_at",{ascending:false}).limit(100)
 ]);
 const contactMap=new Map((contacts??[]).map(c=>[c.id,c]));
 const deals=opportunities??[];
 const {activeCount,weightedByCurrency,wonByCurrency,wonCount}=calculateCrmPipelineTotals(deals);
 const openTasks=(activities??[]).filter(a=>a.activity_type==="task"&&!a.completed_at);
 const today=new Date().toISOString().slice(0,10);
 return <WorkspaceShell organizationId={organizationId} organizationName={org.name} active="crm" canManageFinance canManageTeam={["owner","admin"].includes(m?.role??"")}>
 <main className="workspace-content crm-page">
 <section className="workspace-intro"><p className="eyebrow">RELATION CLIENT / VENTES</p><h1>CRM commercial.</h1><p>Suivez vos prospects, transformez les opportunités et gardez l'historique des relations au même endroit.</p><div className="crm-shortcuts"><Link href={`/app/${organizationId}#contacts`}>Carnet de contacts ↗</Link><Link href={`/app/${organizationId}/communications`}>Communications ↗</Link><Link href={`/app/${organizationId}/receivables`}>Créances ↗</Link></div></section>
 {error&&<p className="auth-error">Le CRM commercial nécessite l'application de la migration dédiée dans Supabase.</p>}
 <section className="crm-kpis"><article><small>OPPORTUNITÉS ACTIVES</small><strong>{activeCount}</strong><span>Toutes devises · montants séparés</span></article><article><small>PIPELINE PONDÉRÉ</small><div className="crm-kpi-currencies">{weightedByCurrency.length?weightedByCurrency.map(item=><strong key={item.currency}>{formatMinorAmount(item.amount,item.currency)}</strong>):<strong>—</strong>}</div><span>Valeur × probabilité · par devise</span></article><article><small>CONTRATS GAGNÉS</small><div className="crm-kpi-currencies">{wonByCurrency.length?wonByCurrency.map(item=><strong key={item.currency}>{formatMinorAmount(item.amount,item.currency)}</strong>):<strong>—</strong>}</div><span>{wonCount} affaire(s) · montants séparés par devise</span></article><article><small>TÂCHES À FAIRE</small><strong>{openTasks.length}</strong><span>Actions commerciales ouvertes</span></article></section>
 <section className="crm-section"><div className="crm-section-heading"><div><p className="eyebrow">PIPELINE COMMERCIAL</p><h2>Opportunités par étape</h2></div><span>{deals.length} affaire(s)</span></div>
 <div className="crm-board">{stages.map(stage=>{const items=deals.filter(d=>d.stage===stage.id);const totals=sumCrmStageAmountsByCurrency(items);return <section className={"crm-column crm-"+stage.tone} key={stage.id}><header><div><strong>{stage.label}</strong><span>{items.length}</span></div><div className="crm-column-amounts">{totals.map(item=><small key={item.currency}>{formatMinorAmount(item.amount,item.currency)}</small>)}</div></header>{items.map(d=><article className="crm-deal" key={d.id}><strong>{d.title}</strong><span>{contactMap.get(d.contact_id)?.display_name??"Contact"}</span><b>{formatMinorAmount(BigInt(String(d.amount_minor)),d.currency_code)}</b><div className="crm-deal-meta"><span>{d.probability}% · {d.expected_close_date??"Sans échéance"}</span></div><form action={moveOpportunity}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="opportunityId" value={d.id}/><select name="stage" defaultValue={d.stage} aria-label="Changer l'étape">{stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select><button>Déplacer</button></form></article>)}{!items.length&&<p className="crm-column-empty">Aucune affaire</p>}</section>})}</div>
 </section>
 <div className="crm-forms-grid">
 <section className="crm-form-card"><p className="eyebrow">DÉVELOPPEMENT COMMERCIAL</p><h2>Nouvelle opportunité</h2><form action={createOpportunity}><input type="hidden" name="organizationId" value={organizationId}/><label>Nom de l'affaire<input name="title" required minLength={2} maxLength={180} placeholder="Ex. Contrat annuel de maintenance"/></label><label>Client / prospect<select name="contactId" required><option value="">Choisir un contact</option>{(contacts??[]).map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label><div className="crm-form-row"><label>Montant (unités mineures)<input name="amountMinor" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={19} defaultValue="0" required/></label><label>Probabilité (%)<input name="probability" type="number" min="0" max="100" defaultValue="25" required/></label></div><div className="crm-form-row"><label>Devise<input name="currency" defaultValue={org.currency_code} maxLength={3} required/></label><label>Clôture prévue<input name="expectedCloseDate" type="date" min={today}/></label></div><div className="crm-form-row"><label>Étape<select name="stage">{stages.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label><label>Origine<input name="source" maxLength={120} placeholder="Recommandation, site…"/></label></div><label>Description<textarea name="description" rows={3} maxLength={5000}/></label><button>Créer l'opportunité</button></form></section>
 <section className="crm-form-card"><p className="eyebrow">SUIVI RELATIONNEL</p><h2>Ajouter une activité</h2><form action={createCrmActivity}><input type="hidden" name="organizationId" value={organizationId}/><label>Contact<select name="contactId" defaultValue=""><option value="">Associer via une opportunité</option>{(contacts??[]).map(c=><option key={c.id} value={c.id}>{c.display_name}</option>)}</select></label><label>Opportunité<select name="opportunityId" defaultValue=""><option value="">Aucune</option>{deals.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label><label>Type<select name="activityType"><option value="call">Appel</option><option value="meeting">Rendez-vous</option><option value="task">Tâche</option><option value="note">Note</option><option value="email">E-mail</option><option value="whatsapp">WhatsApp</option><option value="other">Autre</option></select></label><label>Intitulé<input name="title" required minLength={2} maxLength={180} placeholder="Ex. Rappeler le prospect"/></label><label>Échéance<input name="dueAt" type="datetime-local"/></label><label>Compte rendu / détails<textarea name="details" rows={3} maxLength={5000}/></label><button>Enregistrer l'activité</button></form></section></div>
 <section className="crm-section crm-timeline"><div className="crm-section-heading"><div><p className="eyebrow">TIMELINE</p><h2>Historique des interactions</h2></div><span>100 dernières activités</span></div>{(activities??[]).map(a=><article key={a.id}><span className="crm-activity-icon"><CrmActivityIcon type={a.activity_type} /></span><div><strong>{a.title}</strong><p>{contactMap.get(a.contact_id??"")?.display_name??deals.find(d=>d.id===a.opportunity_id)?.title??"Relation client"} · {a.activity_type}</p>{a.details&&<small>{a.details}</small>}{a.due_at&&<small>Échéance : {new Date(a.due_at).toLocaleString("fr-FR")}</small>}</div><time>{new Date(a.created_at).toLocaleDateString("fr-FR")}</time>{a.activity_type==="task"&&!a.completed_at&&<form action={completeCrmActivity}><input type="hidden" name="organizationId" value={organizationId}/><input type="hidden" name="activityId" value={a.id}/><button>Terminer</button></form>}</article>)}{(!activities||activities.length===0)&&<div className="workspace-empty"><h3>Aucune interaction enregistrée.</h3><p>Les appels, rendez-vous, notes et tâches apparaîtront ici.</p></div>}</section>
 <p className="crm-note">Le pipeline pondéré est calculé à partir des montants et probabilités saisis dans chaque devise. Les totaux de chaque étape sont ventilés par devise : aucune somme en XOF, EUR, USD ou autre devise n'est mélangée. Les étapes et interactions sont propres à chaque organisation. Les envois réels restent gérés par le centre de communication.</p>
 </main></WorkspaceShell>;
}
