import {notFound,redirect} from "next/navigation";
import Link from "next/link";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
export const dynamic="force-dynamic";
type Metric={status:string;total:number};
type Reviewer={user_id:string;display_name:string;active_assignments:number;overdue_assignments:number;completed_30d:number;average_completion_hours:number|null};
type Reassignment={event_id:string;document_title:string;organization_name:string;actor_name:string;created_at:string;reason:string|null;previous_reviewer:string|null;next_reviewer:string|null};
type Snapshot={generated_at:string;totals:{organizations:number;documents:number;active_assignments:number;overdue_assignments:number;completed_30d:number;reviewers_active:number;reviewers_supervisors:number};document_statuses:Metric[];trust_statuses:Metric[];reviewers:Reviewer[];reassignments:Reassignment[]};
const fmt=(n:number)=>new Intl.NumberFormat("fr-FR").format(n);
export default async function TrustCommandCenterPage(){
 let session;try{session=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await session.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 let admin;try{admin=createSupabaseAdminClient();}catch{notFound();}
 const {data:grant}=await admin.from("platform_verification_supervisors").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)notFound();
 const {data,error}=await admin.rpc("get_trust_command_center_snapshot",{target_supervisor_user_id:auth.user.id});
 if(error||!data)throw new Error("Tableau de pilotage momentanément indisponible.");
 const s=data as Snapshot;
 return <main className="workspace-content" style={{maxWidth:"1240px",margin:"0 auto",padding:"2rem"}}>
  <section className="workspace-intro"><p className="eyebrow">PACTORA / PLATFORM GOVERNANCE</p><h1>Trust Command Center.</h1><p>Pilotage global des dossiers, des capacités de revue et des réattributions.</p><p className="field-hint">Instantané du {new Date(s.generated_at).toLocaleString("fr-FR")} · Superviseur habilité.</p><div style={{display:"flex",gap:".75rem",flexWrap:"wrap"}}><Link className="file-open" href="/admin/verification/evidence">Ouvrir la file de revue ↗</Link><Link className="file-open" href="/admin/verification/reviewers">Administrer les habilitations ↗</Link></div></section>
  <section className="file-list" style={{marginBottom:"1.25rem"}}><div className="sales-form-grid">
   {[[s.totals.organizations,"Organisations suivies"],[s.totals.documents,"Pièces institutionnelles"],[s.totals.active_assignments,"Affectations actives"],[s.totals.overdue_assignments,"Affectations hors SLA 48 h"],[s.totals.completed_30d,"Revues terminées · 30 jours"],[s.totals.reviewers_active,"Reviewers actifs"],[s.totals.reviewers_supervisors,"Superviseurs actifs"]].map(([v,l])=><div className="team-governance-note" key={String(l)}><strong>{fmt(Number(v))}</strong><p>{l}</p></div>)}
  </div></section>
  <div className="sales-form-grid" style={{alignItems:"start"}}>
   <section className="workspace-section"><h2>État des pièces</h2>{(s.document_statuses??[]).map(x=><div className="file-card" key={x.status}><strong>{x.status}</strong><span>{fmt(x.total)}</span></div>)}</section>
   <section className="workspace-section"><h2>Confiance organisationnelle</h2>{(s.trust_statuses??[]).map(x=><div className="file-card" key={x.status}><strong>{x.status}</strong><span>{fmt(x.total)}</span></div>)}</section>
  </div>
  <section className="workspace-section" style={{marginTop:"1.25rem"}}><p className="eyebrow">CAPACITÉ OPÉRATIONNELLE</p><h2>Charge et performance des reviewers</h2>
   {(s.reviewers??[]).length?(s.reviewers??[]).map(r=><article className="file-card" key={r.user_id}><div style={{minWidth:0,flex:1}}><strong>{r.display_name}</strong><p>{fmt(r.active_assignments)} dossier(s) actif(s) · {fmt(r.overdue_assignments)} en retard</p><p>{fmt(r.completed_30d)} clôturé(s) sur 30 jours · durée moyenne {r.average_completion_hours===null?"—":r.average_completion_hours.toFixed(1)+" h"}</p></div></article>):<p className="field-hint">Aucun reviewer actif.</p>}
   <p className="field-hint">Durée calculée entre attribution et clôture, sur les dossiers clôturés dans les 30 derniers jours. Indicateur descriptif, pas mesure de qualité.</p>
  </section>
  <section className="workspace-section" style={{marginTop:"1.25rem"}}><p className="eyebrow">TRACE DE GOUVERNANCE</p><h2>Dernières réattributions</h2>
   {(s.reassignments??[]).length?<ol className="verification-steps">{s.reassignments.map(e=><li key={e.event_id}><strong>{e.document_title} · {e.organization_name}</strong><span>{e.actor_name} · {new Date(e.created_at).toLocaleString("fr-FR")}</span><span>{e.previous_reviewer??"Reviewer précédent"} → {e.next_reviewer??"Reviewer cible"}</span>{e.reason?<span>Motif : {e.reason}</span>:null}</li>)}</ol>:<p className="field-hint">Aucune réattribution enregistrée.</p>}
  </section>
  <p className="field-hint" style={{marginTop:"1rem"}}>Ces agrégats décrivent l’activité opérationnelle. Ils ne certifient ni la validité juridique, ni un contrôle KYC/KYB externe. Les escalades SLA restent manuelles ; aucun ordonnanceur ni notification externe n’est activé.</p>
 </main>;
}
