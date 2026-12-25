"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";
type Channel = { id: string; name: string; slug: string; description: string; created_at: string };
type Message = { id: string; channel_id: string; author_id: string; body: string; reply_to_id: string | null; edited_at: string | null; created_at: string };
export function ChatWorkspace({ organizationId, currentUserId, initialChannels, memberNames, canCreate, canModerate }: { organizationId: string; currentUserId: string; initialChannels: Channel[]; memberNames: Record<string, string>; canCreate: boolean; canModerate: boolean }) {
  const [channels, setChannels] = useState(initialChannels), [activeId, setActiveId] = useState(initialChannels[0]?.id ?? "");
  const [messages, setMessages] = useState<Message[]>([]), [draft, setDraft] = useState(""), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [showCreate, setShowCreate] = useState(false), [channelName, setChannelName] = useState(""), [channelDescription, setChannelDescription] = useState("");
  const [replyingTo, setReplyingTo] = useState<Message | null>(null), [search, setSearch] = useState(""), [editingId, setEditingId] = useState(""), [editDraft, setEditDraft] = useState("");
  const active = channels.find((channel) => channel.id === activeId) ?? null;
  const messageById = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);
  const visibleMessages = useMemo(() => { const needle = search.trim().toLocaleLowerCase("fr"); return needle ? messages.filter((message) => message.body.toLocaleLowerCase("fr").includes(needle)) : messages; }, [messages, search]);
  const loadMessages = useCallback(async () => {
    if (!activeId) return;
    try { const response = await fetch("/api/organizations/" + organizationId + "/chat/channels/" + activeId + "/messages", { cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Impossible de charger les messages."); setMessages(data.messages ?? []); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Impossible de charger les messages."); }
  }, [organizationId, activeId]);
  useEffect(() => {
    setMessages([]); setEditingId(""); setReplyingTo(null); void loadMessages(); if (!activeId) return;
    let client: ReturnType<typeof createSupabaseBrowserClient> | null = null;
    let channel: ReturnType<ReturnType<typeof createSupabaseBrowserClient>["channel"]> | null = null;
    try { client = createSupabaseBrowserClient(); channel = client.channel("pactora-chat-" + activeId).on("postgres_changes", { event: "INSERT", schema: "public", table: "organization_chat_messages", filter: "channel_id=eq." + activeId }, (payload: { new: Record<string, unknown> }) => { const incoming = payload.new as unknown as Message; setMessages((old) => old.some((message) => message.id === incoming.id) ? old : [...old, incoming]); }).subscribe(); } catch { /* Polling fallback */ }
    const timer = window.setInterval(() => void loadMessages(), 20_000);
    return () => { window.clearInterval(timer); if (client && channel) void client.removeChannel(channel); };
  }, [loadMessages, activeId]);
  async function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const body = draft.trim(); if (!body || !activeId || busy) return; setBusy(true); setError("");
    try { const response = await fetch("/api/organizations/" + organizationId + "/chat/channels/" + activeId + "/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body, reply_to_id: replyingTo?.id ?? null }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Envoi impossible."); setMessages((old) => old.some((message) => message.id === data.message.id) ? old : [...old, data.message]); setDraft(""); setReplyingTo(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Envoi impossible."); } finally { setBusy(false); }
  }
  async function createChannel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!channelName.trim()) return; setBusy(true); setError("");
    try { const response = await fetch("/api/organizations/" + organizationId + "/chat/channels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: channelName, description: channelDescription }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Création du salon impossible."); setChannels((old) => [...old, data.channel]); setActiveId(data.channel.id); setChannelName(""); setChannelDescription(""); setShowCreate(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Création du salon impossible."); } finally { setBusy(false); }
  }
  async function saveEdit(message: Message) {
    const body = editDraft.trim(); if (!body || body.length > 8_000 || busy) return; setBusy(true); setError("");
    try { const response = await fetch("/api/organizations/" + organizationId + "/chat/channels/" + activeId + "/messages", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message_id: message.id, body }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Modification impossible."); setMessages((old) => old.map((item) => item.id === message.id ? data.message : item)); setEditingId(""); setEditDraft(""); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Modification impossible."); } finally { setBusy(false); }
  }
  async function deleteMessage(message: Message) {
    if (busy || !window.confirm("Supprimer définitivement ce message ?")) return; setBusy(true); setError("");
    try { const response = await fetch("/api/organizations/" + organizationId + "/chat/channels/" + activeId + "/messages", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message_id: message.id }) }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Suppression impossible."); setMessages((old) => old.filter((item) => item.id !== message.id)); if (replyingTo?.id === message.id) setReplyingTo(null); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Suppression impossible."); } finally { setBusy(false); }
  }
  return <section className="chat-shell">
    <aside className="chat-sidebar"><div className="chat-sidebar-head"><div><span className="chat-kicker">ESPACE DE TRAVAIL</span><h2>Salons</h2></div>{canCreate && <button type="button" className="chat-add" onClick={() => setShowCreate((value) => !value)} aria-label="Créer un salon">＋</button>}</div>
      {showCreate && <form className="chat-create-form" onSubmit={createChannel}><label>Nom du salon<input autoFocus value={channelName} maxLength={80} onChange={(event) => setChannelName(event.target.value)} placeholder="Ex. Projet Alpha" /></label><label>Description<input value={channelDescription} maxLength={240} onChange={(event) => setChannelDescription(event.target.value)} placeholder="Sujet de discussion" /></label><div><button className="chat-primary" disabled={busy || channelName.trim().length < 2}>Créer</button><button type="button" className="chat-quiet" onClick={() => setShowCreate(false)}>Annuler</button></div></form>}
      <div className="chat-channel-list">{channels.map((channel) => <button type="button" key={channel.id} className={"chat-channel " + (activeId === channel.id ? "is-active" : "")} onClick={() => { setActiveId(channel.id); setReplyingTo(null); setEditingId(""); }}><span className="chat-channel-hash">#</span><span><strong>{channel.name}</strong><small>{channel.description || "Discussion d’équipe"}</small></span></button>)}</div>
      <div className="chat-sidebar-foot"><span className="chat-live-dot" /> Salon privé à l’organisation · actualisation automatique</div>
    </aside>
    <div className="chat-main">{active ? <>
      <header className="chat-header"><div><span className="chat-kicker">CANAL DE DISCUSSION</span><h2><span>#</span> {active.name}</h2><p>{active.description || "Échangez avec les membres de votre organisation."}</p></div><button className="chat-refresh" type="button" onClick={() => void loadMessages()}>↻ Actualiser</button></header>
      <div className="chat-search"><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher dans les 100 derniers messages…" aria-label="Rechercher dans les messages" />{search && <button type="button" onClick={() => setSearch("")}>Effacer</button>}</div>
      <div className="chat-messages" aria-live="polite">{visibleMessages.length ? visibleMessages.map((message) => {
        const parent = message.reply_to_id ? messageById.get(message.reply_to_id) : null, own = message.author_id === currentUserId, authorName = own ? "Vous" : memberNames[message.author_id] ?? "Membre", editing = editingId === message.id;
        return <article className={"chat-message " + (own ? "is-own" : "")} key={message.id}><div className="chat-avatar">{own ? "V" : authorName.slice(0, 1).toUpperCase()}</div><div className="chat-message-content">
          {parent && <div className="chat-reply-context">↳ {parent.body.slice(0, 100)}</div>}
          <div className="chat-message-meta"><strong>{authorName}</strong><time>{new Date(message.created_at).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</time>{message.edited_at && <small className="chat-edited">modifié</small>}</div>
          {editing ? <div className="chat-edit-box"><textarea autoFocus value={editDraft} maxLength={8_000} onChange={(event) => setEditDraft(event.target.value)} /><div><button type="button" className="chat-primary" disabled={busy || !editDraft.trim()} onClick={() => void saveEdit(message)}>Enregistrer</button><button type="button" className="chat-quiet" onClick={() => { setEditingId(""); setEditDraft(""); }}>Annuler</button></div></div> : <p>{message.body}</p>}
          {!editing && <div className="chat-message-actions"><button type="button" className="chat-reply" onClick={() => setReplyingTo(message)}>Répondre</button>{own && <button type="button" className="chat-reply" onClick={() => { setEditingId(message.id); setEditDraft(message.body); }}>Modifier</button>}{(own || canModerate) && <button type="button" className="chat-reply chat-delete" disabled={busy} onClick={() => void deleteMessage(message)}>Supprimer</button>}</div>}
        </div></article>;
      }) : <div className="chat-empty"><span>✳</span><h3>{search ? "Aucun résultat." : "La conversation commence ici."}</h3><p>{search ? "Essayez un autre mot-clé." : "Envoyez le premier message dans le salon " + active.name + "."}</p></div>}</div>
      <form className="chat-composer" onSubmit={send}>{replyingTo && <div className="chat-replying"><span>Réponse à {replyingTo.author_id === currentUserId ? "vous" : "un membre"} : {replyingTo.body.slice(0, 100)}</span><button type="button" onClick={() => setReplyingTo(null)}>×</button></div>}
        <textarea value={draft} maxLength={8_000} rows={2} onChange={(event) => setDraft(event.target.value)} placeholder={"Écrire dans #" + active.name + "…"} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
        <div className="chat-composer-bottom"><small>Entrée pour envoyer · Maj + Entrée pour une nouvelle ligne</small><button className="chat-primary" disabled={busy || !draft.trim()}>{busy ? "Envoi…" : "Envoyer ↗"}</button></div>
      </form>
    </> : <div className="chat-empty chat-no-channel"><span>✳</span><h3>Aucun salon disponible.</h3><p>Créez un salon ou demandez à un administrateur de l’organisation d’en ajouter un.</p></div>}
      {error && <p className="chat-error" role="alert">{error}</p>}
    </div>
  </section>;
}
