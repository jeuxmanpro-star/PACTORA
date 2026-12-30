"use client";
import {useCallback,useEffect,useState} from "react";
import {createClient} from "@supabase/supabase-js";
import styles from "./supplier-rfq-portal-collaboration.module.css";
type Message={id:string;sender_kind:"buyer"|"supplier";body:string;created_at:string};
type Attachment={id:string;name:string;mime_type:string;byte_size:number;uploaded_at:string};
export function SupplierRfqPortalCollaboration({token}:{token:string}){
 const [messages,setMessages]=useState<Message[]>([]),[attachments,setAttachments]=useState<Attachment[]>([]);
 const [draft,setDraft]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{const r=await fetch("/api/public/supplier-rfq/messages",{method:"POST",headers:{"Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({token})});const d=await r.json();if(!r.ok)throw new Error(d.error??"Conversation indisponible.");setMessages(d.messages??[]);setAttachments(d.attachments??[]);},[token]);
 useEffect(()=>{void refresh().catch(e=>setError(e instanceof Error?e.message:"Conversation indisponible."));},[refresh]);
 async function send(){if(!draft.trim())return;setBusy(true);setError("");try{const r=await fetch("/api/public/supplier-rfq/messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,message:draft}),cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error??"Envoi impossible.");setDraft("");setMessages(d.messages??[]);setAttachments(d.attachments??[]);}catch(e){setError(e instanceof Error?e.message:"Envoi impossible.");}finally{setBusy(false);}}
 async function upload(file:File){setBusy(true);setError("");setNotice("");try{
  const allowed=["application/pdf","image/jpeg","image/png","image/webp","application/vnd.openxmlformats-officedocument.wordprocessingml.document","application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"];
  if(!allowed.includes(file.type)||file.size>20*1024*1024)throw new Error("Formats PDF, JPG, PNG, WebP, DOCX ou XLSX · 20 Mio maximum.");
  const t=await fetch("/api/public/supplier-rfq/attachment-ticket",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,name:file.name,mimeType:file.type,size:file.size}),cache:"no-store"});const td=await t.json();if(!t.ok)throw new Error(td.error??"Dépôt refusé.");
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;if(!url||!key)throw new Error("Stockage indisponible.");
  const supabase=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const {error:uploadError}=await supabase.storage.from(td.bucket).upload(td.object_path,file,{contentType:file.type,upsert:false});if(uploadError)throw new Error("Le fichier n'a pas pu être téléversé.");
  const done=await fetch("/api/public/supplier-rfq/attachment-finalize",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token,objectPath:td.object_path}),cache:"no-store"});const dd=await done.json();if(!done.ok)throw new Error(dd.error??"Enregistrement impossible.");
  setNotice("Document transmis à l'acheteur.");await refresh();
 }catch(e){setError(e instanceof Error?e.message:"Dépôt impossible.");}finally{setBusy(false);}}
 return <section className={styles.panel}><header><div><p className={styles.eyebrow}>ÉCHANGES CONFIDENTIELS</p><h2>Conversation avec l'acheteur</h2></div><span>Privé</span></header>
 <div className={styles.messages}>{messages.length?messages.map(m=><article key={m.id} className={m.sender_kind==="supplier"?styles.mine:styles.theirs}><small>{m.sender_kind==="supplier"?"Vous":"Acheteur"} · {new Date(m.created_at).toLocaleString("fr-FR")}</small><p>{m.body}</p></article>):<p className={styles.empty}>Aucun message. Vous pouvez demander une précision à l'acheteur.</p>}</div>
 <div className={styles.composer}><textarea value={draft} onChange={e=>setDraft(e.target.value)} maxLength={5000} rows={3} placeholder="Écrire un message ou une question…"/><button type="button" disabled={busy||!draft.trim()} onClick={()=>void send()}>{busy?"En cours…":"Envoyer"}</button></div>
 <div className={styles.attachments}><strong>Documents transmis</strong>{attachments.map(a=><span key={a.id}>📎 {a.name} · {(a.byte_size/1024/1024).toFixed(2)} Mio</span>)}<label className={styles.upload}>Joindre un devis ou justificatif<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx" disabled={busy} onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.currentTarget.value="";}}/></label></div>
 {notice&&<p className={styles.notice}>{notice}</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
 </section>;
}