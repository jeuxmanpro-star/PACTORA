"use client";
import { useEffect, useState } from "react";
type Report={report_id:string;package_id:string;review_id:string|null;package_title:string|null;creator_name:string|null;reason:string;details:string;status:string;created_at:string;reporter_user_id:string};
const reasonLabels:Record<string,string>={copyright:"Droits d’auteur",malware_or_security:"Sécurité / fichier malveillant",misleading:"Contenu trompeur",spam:"Spam",abusive_content:"Contenu abusif",license_violation:"Violation de licence",other:"Autre"};
export function MarketplaceModerationStudio({organizationId}:{organizationId:string}){
 const [reports,setReports]=useState<Report[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState<string|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
 async function refresh(){
  setLoading(true);setError("");
  try{const response=await fetch("/api/organizations/"+organizationId+"/marketplace/moderation",{credentials:"same-origin",cache:"no-store"});const data=await response.json() as {reports?:Report[];error?:string};if(!response.ok)throw Error(data.error??"Accès à la modération impossible.");setReports(data.reports??[]);}
  catch(cause){setError(cause instanceof Error?cause.message:"Chargement impossible.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void refresh();},[organizationId]);
 async function decide(report:Report,action:string){
  if(busy)return;setBusy(report.report_id);setError("");setNotice("");
  try{const response=await fetch("/api/organizations/"+organizationId+"/marketplace/moderation",{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({reportId:report.report_id,action})});const data=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(data.error??"Décision impossible.");setNotice(data.message??"Décision enregistrée.");await refresh();}
  catch(cause){setError(cause instanceof Error?cause.message:"Décision impossible.");}
  finally{setBusy(null);}
 }
 return <section className="workspace-section">
  <div className="workspace-section-heading"><div><p className="eyebrow">CONFIANCE & SÉCURITÉ</p><h2>File de modération</h2></div><span>{reports.length} signalement(s)</span></div>
  <p className="mb-4 text-sm opacity-70">Les signalements sont privés. Seuls les modérateurs Pactora habilités peuvent consulter cette file et prendre une décision.</p>
  {notice?<p role="status" className="pact-format-success mb-3">{notice}</p>:null}
  {error?<div role="alert" className="pact-format-error mb-3">{error}</div>:null}
  {loading?<p className="workspace-empty">Chargement de la file…</p>:reports.length===0&&!error?<p className="workspace-empty">Aucun signalement en attente.</p>:null}
  <div className="space-y-3">{reports.map(report=><article key={report.report_id} className="file-card space-y-3">
   <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-semibold">{report.package_title??"Ressource supprimée ou indisponible"}</h3><p className="text-xs opacity-65">Créateur : {report.creator_name??"—"} · {new Date(report.created_at).toLocaleString("fr-FR")}</p></div><span className="rounded-full border px-3 py-1 text-xs">{reasonLabels[report.reason]??report.reason}</span></div>
   <p className="whitespace-pre-wrap text-sm">{report.details}</p>
   <div className="flex flex-wrap gap-2">
    <button className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"marked_in_review")}>{busy===report.report_id?"Traitement…":"Marquer en examen"}</button>
    {report.review_id?<button className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"hide_review")}>Masquer l’avis</button>:<button className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"hide_package")}>Dépublier la ressource</button>}
    <button className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"dismiss_report")}>Classer sans suite</button>
   </div>
  </article>)}</div>
  <div className="mt-4"><button className="quiet-button" onClick={()=>void refresh()} disabled={loading}>Actualiser la file</button></div>
 </section>;
}
