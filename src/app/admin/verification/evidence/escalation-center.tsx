import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {acknowledgeTrustReviewNotificationAction,processTrustReviewEscalationsAction} from "./escalation-actions";

export async function TrustEscalationCenter(){
 const session=await createSupabaseServerClient(),admin=createSupabaseAdminClient();
 const {data:auth}=await session.auth.getUser();
 if(!auth.user)return null;
 const {data:reviewer}=await admin.from("platform_verification_reviewers").select("user_id")
  .eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!reviewer)return null;
 const [{data:notifications},{data:assignments},{count:unreadCount}]=await Promise.all([
  admin.from("platform_reviewer_notifications").select("id,title,body,notification_type,created_at,read_at")
   .eq("reviewer_user_id",auth.user.id).order("created_at",{ascending:false}).limit(20),
  admin.from("organization_verification_review_assignments").select("id,status,assigned_at,due_at,completed_at")
   .eq("reviewer_user_id",auth.user.id),
  admin.from("platform_reviewer_notifications").select("id",{count:"exact",head:true})
   .eq("reviewer_user_id",auth.user.id).is("read_at",null)
 ]);
 const now=Date.now(),rows=assignments??[];
 const active=rows.filter(x=>x.status==="active"),completed=rows.filter(x=>x.status==="completed");
 const overdue=active.filter(x=>new Date(x.due_at).getTime()<now);
 const durations=completed.filter(x=>x.completed_at).map(x=>(new Date(x.completed_at!).getTime()-new Date(x.assigned_at).getTime())/3600000).filter(x=>Number.isFinite(x)&&x>=0);
 const average=durations.length?durations.reduce((a,b)=>a+b,0)/durations.length:null;
 const unread=unreadCount??0;
 return <section className="file-list" style={{marginBottom:"1.25rem"}}>
  <div className="workspace-section-heading"><div><p className="eyebrow">TRUST SLA / OPERATIONS</p><h2>Alertes et performance reviewer</h2></div><span className="document-status">{unread} non lue(s)</span></div>
  <div className="sales-form-grid">
   <div className="team-governance-note"><strong>{active.length}</strong><p>Affectations actives</p></div>
   <div className="team-governance-note"><strong>{overdue.length}</strong><p>Affectations dépassant 48 h</p></div>
   <div className="team-governance-note"><strong>{completed.length}</strong><p>Dossiers terminés</p></div>
   <div className="team-governance-note"><strong>{average===null?"—":average.toFixed(1)+" h"}</strong><p>Durée moyenne d’affectation clôturée</p></div>
  </div>
  <form action={processTrustReviewEscalationsAction} style={{margin:"1rem 0"}}>
   <button className="sales-submit" type="submit">Actualiser les escalades SLA</button>
   <p className="field-hint">Déclenche les seuils persistants à 24 h, 48 h et 72 h. Cette action est manuelle : aucun ordonnanceur n’est configuré.</p>
  </form>
  <div className="workspace-section"><h3>Centre de notifications interne</h3>
   {(notifications??[]).length?(notifications??[]).map(item=><article key={item.id} className="file-card" style={{alignItems:"flex-start",opacity:item.read_at?0.72:1}}>
    <span className="file-icon">{item.notification_type==="sla_critical"?"URG":item.notification_type==="sla_overdue"?"SLA":"INFO"}</span>
    <div style={{minWidth:0,flex:1}}><strong>{item.title}</strong><p>{item.body}</p><span className="field-hint">{new Date(item.created_at).toLocaleString("fr-FR")} · {item.read_at?"Lue":"Non lue"}</span></div>
    {!item.read_at?<form action={acknowledgeTrustReviewNotificationAction}><input type="hidden" name="notificationId" value={item.id}/><button className="file-open" type="submit">Marquer comme lue</button></form>:null}
   </article>):<p className="field-hint">Aucune alerte SLA enregistrée pour ce compte reviewer.</p>}
  </div>
  <p className="field-hint">Les alertes sont privées au reviewer affecté. Aucun email/SMS ni transfert automatique à un superviseur n’est effectué. Les durées sont des indicateurs descriptifs, pas une mesure de qualité.</p>
 </section>;
}
