import {notFound,redirect} from "next/navigation";
import Link from "next/link";
import {createSupabaseServerClient} from "@/lib/supabase/server";
import {createSupabaseAdminClient} from "@/lib/supabase/admin";
import {activatePlatformReviewerAction,deactivatePlatformReviewerAction,grantPlatformSupervisorAction,revokePlatformSupervisorAction} from "./actions";
export const dynamic="force-dynamic";
type Params=Promise<{result?:string;page?:string}>;
const PAGE_SIZE=25;
const messages:Record<string,string>={"reviewer-activated":"Compte reviewer activé ou mis à jour.","reviewer-deactivated":"Accès reviewer désactivé.","supervisor-granted":"Habilitation superviseur accordée.","supervisor-revoked":"Habilitation superviseur révoquée."};
export default async function ReviewerAdministrationPage({searchParams}:{searchParams?:Params}){
 let session;try{session=await createSupabaseServerClient();}catch{redirect("/auth/sign-in");}
 const {data:auth}=await session.auth.getUser();if(!auth.user)redirect("/auth/sign-in");
 let admin;try{admin=createSupabaseAdminClient();}catch{notFound();}
 const {data:grant}=await admin.from("platform_verification_supervisors").select("user_id").eq("user_id",auth.user.id).eq("active",true).maybeSingle();
 if(!grant)notFound();
 const params=searchParams?await searchParams:{};
 const requestedPage=Number.parseInt(params.page??"1",10),pageNumber=Number.isFinite(requestedPage)?Math.max(1,requestedPage):1;
 const {data:reviewers,count:reviewerCount}=await admin.from("platform_verification_reviewers")
  .select("user_id,display_name,active,granted_by,created_at,updated_at",{count:"exact"})
  .order("display_name").range((pageNumber-1)*PAGE_SIZE,pageNumber*PAGE_SIZE-1);
 const reviewerIds=(reviewers??[]).map(x=>x.user_id);
 const [{data:supervisors},{data:events},{data:countData}]=reviewerIds.length?await Promise.all([
  admin.from("platform_verification_supervisors").select("user_id,active,granted_by,granted_at,revoked_at").in("user_id",reviewerIds),
  admin.from("platform_verification_governance_events").select("id,actor_user_id,target_user_id,event_type,metadata,created_at").order("created_at",{ascending:false}).limit(50),
  admin.rpc("get_trust_reviewer_assignment_counts",{target_supervisor_user_id:auth.user.id,target_reviewer_ids:reviewerIds})
 ]):[{data:[]},{data:[]},{data:{}}];
 const supervisorMap=new Map((supervisors??[]).map(x=>[x.user_id,x]));
 const activeCounts=(countData??{}) as Record<string,number>;
 const names=new Map((reviewers??[]).map(x=>[x.user_id,x.display_name]));
 const totalPages=Math.max(1,Math.ceil((reviewerCount??0)/PAGE_SIZE));
 return <main className="workspace-content" style={{maxWidth:"1180px",margin:"0 auto",padding:"2rem"}}>
  <section className="workspace-intro"><p className="eyebrow">PACTORA / PLATFORM GOVERNANCE</p><h1>Administration des habilitations.</h1><p>Gestion contrôlée des reviewers et des superviseurs de la vérification institutionnelle.</p><p className="field-hint">Les actions nécessitent une habilitation superviseur active. Aucun compte utilisateur n’est créé et aucun email d’invitation n’est envoyé.</p><Link className="file-open" href="/admin/verification/command-center">Retour au Trust Command Center ↗</Link></section>
  {params.result&&messages[params.result]?<p className="team-governance-note" role="status">{messages[params.result]}</p>:null}
  <section className="workspace-section" style={{marginBottom:"1.25rem"}}><p className="eyebrow">ONBOARDING CONTRÔLÉ</p><h2>Activer un reviewer existant</h2><p>Renseignez l’UUID d’un compte Pactora déjà créé. Le compte est vérifié côté serveur avant attribution du rôle.</p>
   <form action={activatePlatformReviewerAction} className="sales-form"><div className="sales-form-grid"><label>UUID du compte utilisateur<input name="userId" required placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" pattern="[0-9a-fA-F-]{36}"/></label><label>Nom affiché<input name="displayName" required minLength={2} maxLength={120} placeholder="Nom du reviewer"/></label></div><button className="sales-submit" type="submit">Activer / mettre à jour le reviewer</button></form>
  </section>
  <section className="workspace-section" style={{marginBottom:"1.25rem"}}><p className="eyebrow">ÉQUIPE DE CONFIANCE</p><h2>Comptes reviewer et superviseurs</h2><p className="field-hint">{reviewerCount??0} comptes habilités · page {pageNumber}/{totalPages} · {PAGE_SIZE} par page.</p>
   {(reviewers??[]).length?(reviewers??[]).map(r=>{const sup=supervisorMap.get(r.user_id),active=activeCounts[r.user_id]??0;return <article className="file-card" key={r.user_id} style={{alignItems:"flex-start",marginBottom:".75rem"}}><div style={{minWidth:0,flex:1}}><strong>{r.display_name}</strong><p>{r.active?"Reviewer actif":"Reviewer désactivé"} · {sup?.active?"Superviseur actif":sup?"Superviseur révoqué":"Reviewer standard"} · {active} dossier(s) actif(s)</p><code style={{overflowWrap:"anywhere"}}>{r.user_id}</code><p className="field-hint">Ajouté le {new Date(r.created_at).toLocaleString("fr-FR")} · mise à jour {new Date(r.updated_at).toLocaleString("fr-FR")}</p>
   <div className="sales-form-grid" style={{marginTop:".5rem"}}>{r.active?<form action={deactivatePlatformReviewerAction}><input type="hidden" name="userId" value={r.user_id}/><button className="file-open" type="submit" disabled={active>0||!!sup?.active}>{active>0?"Dossiers à réattribuer":sup?.active?"Révoquer d’abord le rôle superviseur":"Désactiver reviewer"}</button></form>:<form action={activatePlatformReviewerAction}><input type="hidden" name="userId" value={r.user_id}/><input type="hidden" name="displayName" value={r.display_name}/><button className="file-open" type="submit">Réactiver reviewer</button></form>}
   {sup?.active?<form action={revokePlatformSupervisorAction}><input type="hidden" name="userId" value={r.user_id}/><button className="file-open" type="submit">Révoquer superviseur</button></form>:r.active?<form action={grantPlatformSupervisorAction}><input type="hidden" name="userId" value={r.user_id}/><button className="file-open" type="submit">Promouvoir superviseur</button></form>:null}</div>
   </div></article>;}):<p className="field-hint">Aucun reviewer enregistré.</p>}
  <nav style={{display:"flex",gap:"1rem",margin:"1rem 0"}}>{pageNumber>1?<Link className="file-open" href={"/admin/verification/reviewers?page="+(pageNumber-1)}>← Précédent</Link>:null}{pageNumber<totalPages?<Link className="file-open" href={"/admin/verification/reviewers?page="+(pageNumber+1)}>Suivant →</Link>:null}</nav></section>
  <section className="workspace-section"><p className="eyebrow">AUDIT IMMUTABLE</p><h2>Journal des habilitations · 50 événements récents</h2>
   {(events??[]).length?<ol className="verification-steps">{(events??[]).map(e=><li key={e.id}><strong>{e.event_type}</strong><span>{names.get(e.target_user_id)??e.target_user_id} · cible</span><span>{names.get(e.actor_user_id)??e.actor_user_id} · administrateur</span><span>{new Date(e.created_at).toLocaleString("fr-FR")}</span></li>)}</ol>:<p className="field-hint">Aucun événement d’administration enregistré.</p>}
  </section>
  <p className="field-hint" style={{marginTop:"1rem"}}>Garde-fous : pas d’auto-attribution, aucun reviewer désactivé avec des dossiers actifs, aucun superviseur révoqué si cela laisse la plateforme sans superviseur actif. La désactivation d’un rôle ne supprime pas le compte Pactora.</p>
 </main>;
}
