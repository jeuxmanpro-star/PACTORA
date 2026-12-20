"use client";
import {useRouter} from "next/navigation";
import {useRef,useState} from "react";
export type MarketplacePactListing={
 id:string;title:string;description:string;creator_name:string;category:string;version:string;license:string;download_count:number;
 rating_average:number;review_count:number;is_favorited:boolean;recent_reviews:Array<{rating:number;title:string;body:string}>;versions:Array<{version:string;release_notes:string;created_at:string}>;installation:{id:string;installed_version:string}|null;
};
const categoryLabels:Record<string,string>={document_template:"Modèle documentaire",stamp_pack:"Pack de tampons",signature_pack:"Pack de signatures",brand_kit:"Identité visuelle",business_pack:"Pack entreprise",education_pack:"Pack éducation",other:"Autre ressource"};
const licenseLabels:Record<string,string>={"CC0-1.0":"CC0 · domaine public","CC-BY-4.0":"CC BY 4.0 · attribution","CC-BY-SA-4.0":"CC BY-SA 4.0",MIT:"MIT","Apache-2.0":"Apache 2.0",proprietary:"Propriétaire"};
export function MarketplaceStudio({organizationId,canPublish,listings}:{organizationId:string;canPublish:boolean;listings:MarketplacePactListing[]}){
 const router=useRouter(),fileRef=useRef<HTMLInputElement>(null);
 const [busy,setBusy]=useState(false),[installing,setInstalling]=useState<string|null>(null),[engaging,setEngaging]=useState<string|null>(null),[updating,setUpdating]=useState<string|null>(null);
 const [error,setError]=useState(""),[notice,setNotice]=useState(""),[favoriteState,setFavoriteState]=useState<Record<string,boolean>>({}),[reviewOpen,setReviewOpen]=useState<string|null>(null);
 async function publish(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;const form=event.currentTarget;setBusy(true);setError("");setNotice("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/publish`,{method:"POST",body:new FormData(form),credentials:"same-origin"});const result=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(result.error??"Publication impossible.");setNotice(result.message??"Ressource publiée.");form.reset();if(fileRef.current)fileRef.current.value="";router.refresh();}
  catch(cause){setError(cause instanceof Error?cause.message:"Publication impossible.");}finally{setBusy(false);}
 }
 async function install(id:string){
  if(installing)return;setInstalling(id);setError("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/${id}/install`,{method:"POST",credentials:"same-origin"});const result=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(result.error??"Installation impossible.");setNotice(result.message??"Ressource installée.");router.refresh();}
  catch(cause){setError(cause instanceof Error?cause.message:"Installation impossible.");}finally{setInstalling(null);}
 }
 async function publishVersion(id:string,event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(updating)return;const form=event.currentTarget;setUpdating(id);setError("");setNotice("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/${id}/versions`,{method:"POST",body:new FormData(form),credentials:"same-origin"});const result=await response.json() as {error?:string;message?:string};if(!response.ok)throw Error(result.error??"Mise à jour impossible.");setNotice(result.message??"Nouvelle version publiée.");form.reset();router.refresh();}
  catch(cause){setError(cause instanceof Error?cause.message:"Mise à jour impossible.");}finally{setUpdating(null);}
 }
 async function updateInstalled(item:MarketplacePactListing){
  if(!item.installation||updating)return;setUpdating(item.id);setError("");setNotice("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/${item.id}/installs/${item.installation.id}/update`,{method:"POST",credentials:"same-origin"});const result=await response.json() as {error?:string;message?:string;warning?:string;version?:string;upToDate?:boolean};if(!response.ok)throw Error(result.error??"Mise à jour impossible.");setNotice(result.message??result.warning??(result.upToDate?"Ressource déjà à jour.":`Version ${result.version} installée.`));router.refresh();}
  catch(cause){setError(cause instanceof Error?cause.message:"Mise à jour impossible.");}finally{setUpdating(null);}
 }
 async function engage(id:string,payload:Record<string,unknown>){
  if(engaging)return;setEngaging(id);setError("");
  try{const response=await fetch(`/api/organizations/${organizationId}/marketplace/${id}/engagement`,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(payload)});const result=await response.json() as {error?:string;message?:string;favorited?:boolean};if(!response.ok)throw Error(result.error??"Action impossible.");
   if(payload.action==="favorite")setFavoriteState(current=>({...current,[id]:Boolean(result.favorited)}));else{setNotice(result.message??"Avis publié.");setReviewOpen(null);router.refresh();}
  }catch(cause){setError(cause instanceof Error?cause.message:"Action impossible.");}finally{setEngaging(null);}
 }
 return <div className="space-y-6">
 {canPublish?<section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">ESPACE CRÉATEUR</p><h2>Publier une ressource .pact</h2></div><span>Paquet natif vérifié</span></div><p className="mb-4 max-w-3xl text-sm opacity-75">Le fichier est vérifié, son empreinte est enregistrée et l’original reste conservé dans un stockage privé.</p>
 <form onSubmit={publish} className="grid gap-3 md:grid-cols-2">
 <label className="text-sm font-medium">Nom<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="title" required minLength={3} maxLength={120}/></label>
 <label className="text-sm font-medium">Créateur / studio<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="creatorName" required minLength={2} maxLength={80}/></label>
 <label className="text-sm font-medium">Catégorie<select className="mt-1 w-full rounded-xl border px-3 py-2.5" name="category" defaultValue="document_template">{Object.entries(categoryLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 <label className="text-sm font-medium">Version<input className="mt-1 w-full rounded-xl border px-3 py-2.5" name="version" defaultValue="1.0.0" required/></label>
 <label className="text-sm font-medium md:col-span-2">Description<textarea className="mt-1 w-full rounded-xl border px-3 py-2.5" name="description" required minLength={20} maxLength={2000} rows={3}/></label>
 <label className="text-sm font-medium">Licence<select className="mt-1 w-full rounded-xl border px-3 py-2.5" name="license" defaultValue="CC-BY-4.0">{Object.entries(licenseLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
 <label className="text-sm font-medium">Fichier .pact<input ref={fileRef} className="mt-1 block w-full rounded-xl border px-3 py-2.5 text-sm" name="file" type="file" accept=".pact,application/vnd.pactora.document" required/></label>
 <div className="flex items-end md:col-span-2"><button type="submit" disabled={busy} className="quiet-button">{busy?"Vérification…":"Vérifier et publier ↗"}</button></div></form></section>:<section className="workspace-section"><p className="team-governance-note">Publication réservée aux responsables de l’organisation.</p></section>}
 {notice?<p className="pact-format-success" role="status">{notice}</p>:null}{error?<p className="pact-format-error" role="alert">{error}</p>:null}
 <section className="workspace-section"><div className="workspace-section-heading"><div><p className="eyebrow">RESSOURCES COMMUNAUTAIRES</p><h2>Paquets .pact publiés</h2></div><span>{listings.length} ressource(s)</span></div>
 {listings.length?<div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{listings.map(item=>{const favorite=favoriteState[item.id]??item.is_favorited;return <article key={item.id} className="file-card flex flex-col gap-3">
 <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold uppercase tracking-wide opacity-65">{categoryLabels[item.category]??"Ressource"}</span><span className="text-xs opacity-60">v{item.version}</span></div>
 <h3 className="text-lg font-semibold">{item.title}</h3><p className="text-sm opacity-75">{item.description}</p>
 <div className="flex flex-wrap items-center gap-2 text-sm"><strong>{item.rating_average? `★ ${item.rating_average}/5`:"Pas encore noté"}</strong><span className="opacity-65">({item.review_count} avis)</span><span className="opacity-65">· {item.download_count} installation(s)</span></div>
 <div className="space-y-1 border-t pt-3 text-xs opacity-70"><p>Créé par {item.creator_name}</p><p>{licenseLabels[item.license]??item.license}</p></div>
 {item.versions.length>1?<details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-medium">Historique des versions ({item.versions.length})</summary><div className="mt-2 space-y-2">{item.versions.map((v,index)=><div key={v.version} className="border-t pt-2"><p className="font-semibold">v{v.version}{index===0?" · actuelle":""}</p>{v.release_notes?<p className="text-xs opacity-75">{v.release_notes}</p>:null}<p className="text-[11px] opacity-60">{new Date(v.created_at).toLocaleDateString("fr-FR")}</p></div>)}</div></details>:null}
 {canPublish?<details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">Publier une mise à jour</summary><form className="mt-3 space-y-2" onSubmit={event=>void publishVersion(item.id,event)}><label className="block text-xs">Nouvelle version<input name="version" required placeholder="1.1.0" className="mt-1 w-full rounded-lg border p-2"/></label><label className="block text-xs">Notes de version<textarea name="releaseNotes" maxLength={2000} rows={2} className="mt-1 w-full rounded-lg border p-2" placeholder="Nouveautés et corrections…"/></label><label className="block text-xs">Nouveau fichier .pact<input name="file" type="file" accept=".pact,application/vnd.pactora.document" required className="mt-1 block w-full text-xs"/></label><button type="submit" className="quiet-button" disabled={updating!==null}>{updating===item.id?"Publication…":"Publier la mise à jour"}</button></form></details>:null}
 {item.recent_reviews.length?<div className="rounded-xl border p-3 text-sm"><b>Avis récents</b>{item.recent_reviews.map((review,index)=><div key={index} className="mt-2"><p className="font-medium">{"★".repeat(review.rating)} · {review.title}</p><p className="text-xs opacity-75">{review.body}</p></div>)}</div>:null}
 <div className="mt-auto flex flex-wrap gap-2"><button type="button" className="quiet-button" disabled={engaging!==null} onClick={()=>engage(item.id,{action:"favorite"})}>{favorite?"♥ Enregistré":"♡ Ajouter aux favoris"}</button>
 {item.installation?<div className="flex flex-wrap items-center gap-2"><span className="text-xs opacity-70">Installée · v{item.installation.installed_version}</span>{item.installation.installed_version!==item.version?<button type="button" className="quiet-button" disabled={updating!==null} onClick={()=>updateInstalled(item)}>{updating===item.id?"Mise à jour…":`Mettre à jour vers v${item.version}`}</button>:<span className="text-xs font-medium opacity-70">À jour</span>}</div>:<button type="button" className="quiet-button" disabled={installing!==null} onClick={()=>install(item.id)}>{installing===item.id?"Installation…":"Installer ↗"}</button>}
 <button type="button" className="quiet-button" onClick={()=>setReviewOpen(reviewOpen===item.id?null:item.id)}>Évaluer</button></div>
 {reviewOpen===item.id?<form className="space-y-2 rounded-xl border p-3" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);void engage(item.id,{action:"review",rating:Number(form.get("rating")),title:form.get("title"),body:form.get("body")});}}>
 <label className="block text-xs">Note<select name="rating" defaultValue="5" className="mt-1 w-full rounded-lg border p-2">{[5,4,3,2,1].map(n=><option key={n} value={n}>{n}/5</option>)}</select></label>
 <label className="block text-xs">Titre<input name="title" required minLength={3} maxLength={100} className="mt-1 w-full rounded-lg border p-2"/></label>
 <label className="block text-xs">Avis<textarea name="body" required minLength={10} maxLength={1200} rows={3} className="mt-1 w-full rounded-lg border p-2"/></label>
 <button className="quiet-button" type="submit" disabled={engaging!==null}>{engaging===item.id?"Publication…":"Publier mon avis"}</button></form>:null}
 </article>;})}</div>:<div className="workspace-empty"><h3>Le catalogue communautaire commence ici.</h3><p>Publiez le premier paquet .pact de votre organisation ou revenez découvrir les créations partagées.</p></div>}</section></div>;
}