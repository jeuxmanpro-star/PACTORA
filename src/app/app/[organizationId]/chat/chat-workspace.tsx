"use client";
import { useCallback, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

type Channel={id:string;name:string;slug:string;description:string;created_at:string};
type Message={id:string;channel_id:string;author_id:string;body:string;reply_to_id:string|null;edited_at:string|null;created_at:string};
export function ChatWorkspace({organizationId,currentUserId,initialChannels,memberNames,canCreate}:{organizationId:string;currentUserId:string;initialChannels:Channel[];memberNames:Record<string,string>;canCreate:boolean}){
 const [channels,setChannels]=useState(initialChannels);const [activeId,setActiveId]=useState(initialChannels[0]?.id??"");
 const [messages,setMessages]=useState<Message[]>([]);const [draft,setDraft]=useState("");const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");const [showCreate,setShowCreate]=useState(false);const [channelName,setChannelName]=useState("");const [channelDescription,setChannelDescription]=useState("");
 const [replyingTo,setReplyingTo]=useState<Message|null>(null);
 const active=channels.find(c=>c.id===activeId)??null;
 const loadMessages=useCallback(async()=>{
  if(!activeId)return;
  try{const r=await fetch("/api/organizations/"+organizationId+"/chat/channels/"+activeId+"/messages",{cache:"no-store"});const d=await r.json();if(!r.ok)throw new Error(d.error);setMessages(d.messages??[]);}
  catch(e){setError(e instanceof Error?e.message:"Impossible de charger les messages.");}
 },[organizationId,activeId]);
 useEffect(()=>{setMessages([]);void loadMessages();if(!activeId)return;let client:ReturnType<typeof createSupabaseBrowserClient>|null=null;let channel:ReturnType<ReturnType<typeof createSupabaseBrowserClient>["channel"]>|null=null;try{client=createSupabaseBrowserClient();channel=client.channel("pactora-chat-"+activeId).on("postgres_changes",{event:"INSERT",schema:"public",table:"organization_chat_messages",filter:"channel_id=eq."+activeId},(payload: { new: Record<string, unknown> })=>{const incoming=payload.new as unknown as Message;setMessages(old=>old.some(m=>m.id===incoming.id)?old:[...old,incoming]);}).subscribe();}catch{/* Polling remains the fallback when realtime is unavailable. */}const timer=window.setInterval(()=>void loadMessages(),20000);return()=>{window.clearInterval(timer);if(client&&channel)void client.removeChannel(channel);};},[loadMessages,activeId]);
 async function send(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();const body=draft.trim();if(!body||!activeId||busy)return;setBusy(true);setError("");
  try{const r=await fetch("/api/organizations/"+organizationId+"/chat/channels/"+activeId+"/messages",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({body,reply_to_id:replyingTo?.id??null})});const d=await r.json();if(!r.ok)throw new Error(d.error);setMessages(old=>[...old,d.message]);setDraft("");setReplyingTo(null);}
  catch(e){setError(e instanceof Error?e.message:"Envoi impossible.");}finally{setBusy(false);}
 }
 async function createChannel(event:React.FormEvent<HTMLFormElement>){
  event.preventDefault();if(!channelName.trim())return;setBusy(true);setError("");
  try{const r=await fetch("/api/organizations/"+organizationId+"/chat/channels",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:channelName,description:channelDescription})});const d=await r.json();if(!r.ok)throw new Error(d.error);setChannels(old=>[...old,d.channel]);setActiveId(d.channel.id);setChannelName("");setChannelDescription("");setShowCreate(false);}
  catch(e){setError(e instanceof Error?e.message:"Création du salon impossible.");}finally{setBusy(false);}
 }
 const messageById=new Map(messages.map(m=>[m.id,m]));
 return <section className="chat-shell">
  <aside className="chat-sidebar"><div className="chat-sidebar-head"><div><span className="chat-kicker">ESPACE DE TRAVAIL</span><h2>Salons</h2></div>{canCreate&&<button type="button" className="chat-add" onClick={()=>setShowCreate(v=>!v)} aria-label="Créer un salon">＋</button>}</div>
   {showCreate&&<form className="chat-create-form" onSubmit={createChannel}><label>Nom du salon<input autoFocus value={channelName} maxLength={80} onChange={e=>setChannelName(e.target.value)} placeholder="Ex. Projet Alpha"/></label><label>Description<input value={channelDescription} maxLength={240} onChange={e=>setChannelDescription(e.target.value)} placeholder="Sujet de discussion"/></label><div><button className="chat-primary" disabled={busy||channelName.trim().length<2}>Créer</button><button type="button" className="chat-quiet" onClick={()=>setShowCreate(false)}>Annuler</button></div></form>}
   <div className="chat-channel-list">{channels.map(channel=><button type="button" key={channel.id} className={"chat-channel "+(activeId===channel.id?"is-active":"")} onClick={()=>{setActiveId(channel.id);setReplyingTo(null);}}><span className="chat-channel-hash">#</span><span><strong>{channel.name}</strong><small>{channel.description||"Discussion d’équipe"}</small></span></button>)}</div>
   <div className="chat-sidebar-foot"><span className="chat-live-dot"/> Salon privé à l’organisation · actualisation automatique</div>
  </aside>
  <div className="chat-main">
   {active?<><header className="chat-header"><div><span className="chat-kicker">CANAL DE DISCUSSION</span><h2><span>#</span> {active.name}</h2><p>{active.description||"Échangez avec les membres de votre organisation."}</p></div><button className="chat-refresh" type="button" onClick={()=>void loadMessages()}>↻ Actualiser</button></header>
    <div className="chat-messages" aria-live="polite">{messages.length?messages.map(message=>{const parent=message.reply_to_id?messageById.get(message.reply_to_id):null;const own=message.author_id===currentUserId;const authorName=own?"Vous":memberNames[message.author_id]??"Membre";return <article className={"chat-message "+(own?"is-own":"")} key={message.id}><div className="chat-avatar">{own?"V":authorName.slice(0,1).toUpperCase()}</div><div className="chat-message-content">{parent&&<div className="chat-reply-context">↳ {parent.body.slice(0,100)}</div>}<div className="chat-message-meta"><strong>{authorName}</strong><time>{new Date(message.created_at).toLocaleString("fr-FR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"})}</time></div><p>{message.body}</p><button type="button" className="chat-reply" onClick={()=>setReplyingTo(message)}>Répondre</button></div></article>}) : <div className="chat-empty"><span>✳</span><h3>La conversation commence ici.</h3><p>Envoyez le premier message dans le salon {active.name}.</p></div>}</div>
    <form className="chat-composer" onSubmit={send}>{replyingTo&&<div className="chat-replying"><span>Réponse à {replyingTo.author_id===currentUserId?"vous":"un membre"} : {replyingTo.body.slice(0,100)}</span><button type="button" onClick={()=>setReplyingTo(null)}>×</button></div>}<textarea value={draft} maxLength={8000} rows={2} onChange={e=>setDraft(e.target.value)} placeholder={"Écrire dans #"+active.name+"…"} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();e.currentTarget.form?.requestSubmit();}}}/><div className="chat-composer-bottom"><small>Entrée pour envoyer · Maj + Entrée pour une nouvelle ligne</small><button className="chat-primary" disabled={busy||!draft.trim()}>{busy?"Envoi…":"Envoyer ↗"}</button></div></form>
   </>:<div className="chat-empty chat-no-channel"><span>✳</span><h3>Aucun salon disponible.</h3><p>Créez un salon ou demandez à un administrateur de l’organisation d’en ajouter un.</p></div>}
   {error&&<p className="chat-error" role="alert">{error}</p>}
  </div>
 </section>;
}
