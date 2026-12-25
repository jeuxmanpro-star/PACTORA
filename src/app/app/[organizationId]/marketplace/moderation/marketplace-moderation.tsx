"use client";
import { useCallback, useEffect, useState } from "react";

type Report = {
 report_id: string; package_id: string; review_id: string | null; package_title: string | null;
 creator_name: string | null; review_title: string | null; review_body: string | null;
 reason: string; details: string; status: string; created_at: string; reporter_user_id: string;
};
const reasonLabels: Record<string,string> = {
 copyright:"Droits d’auteur", malware_or_security:"Sécurité / logiciel malveillant", misleading:"Présentation trompeuse",
 spam:"Spam", abusive_content:"Contenu abusif", license_violation:"Violation de licence", other:"Autre",
};
export function MarketplaceModeration({ organizationId }: { organizationId: string }) {
 const [reports,setReports]=useState<Report[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [notes,setNotes]=useState<Record<string,string>>({});
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/reports`,{credentials:"same-origin",cache:"no-store"});const result=await response.json() as {error?:string;reports?:Report[]};if(!response.ok)throw Error(result.error??"Chargement impossible.");setReports(result.reports??[]);}
  catch(cause){setError(cause instanceof Error?cause.message:"Chargement impossible.");}
  finally{setLoading(false);}
 },[organizationId]);
 useEffect(()=>{void load();},[load]);
 async function decide(report:Report,action:string){
  if(busy)return;setBusy(report.report_id);setError("");setNotice("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/reports`,{method:"PATCH",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({reportId:report.report_id,action,note:notes[report.report_id]??""})});const result=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(result.error??"Décision impossible.");setNotice(result.message??"Décision enregistrée.");await load();}
  catch(cause){setError(cause instanceof Error?cause.message:"Décision impossible.");}
  finally{setBusy(null);}
 }
 return <section className="workspace-section space-y-4">
  <div className="workspace-section-heading"><div><p className="eyebrow">CONFIANCE & SÉCURITÉ</p><h2>File de modération</h2></div><button type="button" className="quiet-button" onClick={()=>void load()} disabled={loading}>Actualiser</button></div>
  <p className="text-sm opacity-70">Les décisions sont exécutées côté serveur et consignées dans un journal d’audit. Masquer une ressource la retire du catalogue sans supprimer son fichier ni son historique.</p>
  {notice?<p className="pact-format-success" role="status">{notice}</p>:null}{error?<p className="pact-format-error" role="alert">{error}</p>:null}
  {loading?<p className="text-sm opacity-70">Chargement des signalements…</p>:reports.length===0?<div className="workspace-empty"><h3>Aucun signalement en attente.</h3><p>La file de modération est à jour.</p></div>:
   <div className="space-y-3">{reports.map(report=><article key={report.report_id} className="file-card space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-xs font-semibold uppercase tracking-wide opacity-65">{reasonLabels[report.reason]??report.reason}</span><span className="text-xs opacity-60">{new Date(report.created_at).toLocaleString("fr-FR")}</span></div>
    <h3 className="text-lg font-semibold">{report.package_title??"Ressource indisponible"}</h3><p className="text-xs opacity-65">Créateur : {report.creator_name??"—"}</p>
    {report.review_id?<div className="rounded-xl border p-3 text-sm"><p className="font-semibold">Avis signalé : {report.review_title??"Avis masqué ou indisponible"}</p><p className="mt-1 opacity-75">{report.review_body??"Le contenu de cet avis n’est plus disponible."}</p></div>:null}
    <p className="whitespace-pre-wrap text-sm opacity-80">{report.details||"Aucune précision fournie."}</p>
    <label className="block text-xs">Note de modération<textarea value={notes[report.report_id]??""} onChange={event=>setNotes(current=>({...current,[report.report_id]:event.target.value}))} maxLength={1600} rows={2} className="mt-1 w-full rounded-xl border p-3" placeholder="Motif de la décision, contexte et suivi…"/></label>
    <div className="flex flex-wrap gap-2">
     <button type="button" className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"marked_in_review")}>Prendre en charge</button>
     {report.review_id?<button type="button" className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"hide_review")}>Masquer l’avis</button>:<button type="button" className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"hide_package")}>Masquer la ressource</button>}
     <button type="button" className="quiet-button" disabled={busy!==null} onClick={()=>void decide(report,"dismiss_report")}>Classer sans suite</button>
    </div>
   </article>)}</div>}
 </section>;
}
