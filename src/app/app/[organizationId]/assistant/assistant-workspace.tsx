"use client";

import { useEffect, useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };

const suggestions = [
  "Fais le point sur mes ventes et mes dépenses.",
  "Quels documents récents dois-je surveiller ?",
  "Explique-moi comment mieux utiliser PACTORA.",
  "Quels indicateurs dois-je suivre cette semaine ?",
];

export function AssistantWorkspace({
  organizationId,
  organizationName,
  currency,
}: {
  organizationId: string;
  organizationName: string;
  currency: string;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [configurationMissing, setConfigurationMissing] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const conversationEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    conversationEndRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy || message.length > 2_000) return;

    const history = messages.slice(-8);
    setMessages((current) => [...current, { role: "user", content: message }]);
    setDraft("");
    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/organizations/" + organizationId + "/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
      const payload = await response.json();
      if (!response.ok) {
        if (payload.code === "assistant_not_configured") setConfigurationMissing(true);
        throw new Error(typeof payload.error === "string" ? payload.error : "Réponse indisponible.");
      }
      if (typeof payload.answer !== "string" || !payload.answer.trim()) throw new Error("Réponse vide du moteur IA.");
      setMessages((current) => [...current, { role: "assistant", content: payload.answer }]);
    } catch (cause) {
      setMessages((current) => {
        const failedIndex = current.map((item) => item.role === "user" && item.content === message).lastIndexOf(true);
        return failedIndex < 0 ? current : current.filter((_, index) => index !== failedIndex);
      });
      setDraft(message);
      setError(cause instanceof Error && cause.name === "TimeoutError"
        ? "Le moteur met trop de temps à répondre. Votre message est conservé : vous pouvez réessayer."
        : cause instanceof Error
          ? cause.message
          : "Impossible de joindre PACTOR-AI. Votre message est conservé : vous pouvez réessayer.");
    } finally {
      setBusy(false);
    }
  }

  async function copyAnswer(content: string, index: number) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedIndex(index);
      setError("");
    } catch {
      setError("La copie n’est pas disponible dans ce navigateur. Vous pouvez sélectionner le texte manuellement.");
    }
  }

  return (
    <section className="pactor-ai-workspace" aria-label="Assistant PACTOR-AI">
      <header className="pactor-ai-card-head">
        <div className="pactor-ai-avatar" aria-hidden="true"><span>P</span><i /></div>
        <div className="pactor-ai-head-copy">
          <div className="pactor-ai-title-row"><h2>PACTOR-AI <span>CORE</span></h2><span className="pactor-ai-status"><i /> Contexte de l’organisation actif</span></div>
          <p>{organizationName} · Devise de référence : {currency}</p>
        </div>
        <span className="pactor-ai-readonly">LECTURE SEULE</span>
      </header>

      {messages.length === 0 ? (
        <div className="pactor-ai-welcome">
          <span className="pactor-ai-orbit" aria-hidden="true"><i /><b /><em /></span>
          <p className="pactor-ai-eyebrow">VOTRE ASSISTANT MÉTIER</p>
          <h2>Bonjour. Que souhaitez-vous comprendre ?</h2>
          <p>Je peux analyser les ventes et les dépenses enregistrées, expliquer les indicateurs et vous guider dans les modules de PACTORA.</p>
          <div className="pactor-ai-suggestions">
            {suggestions.map((suggestion) => (
              <button type="button" key={suggestion} onClick={() => void send(suggestion)} disabled={busy}>{suggestion}<span aria-hidden="true">↗</span></button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="pactor-ai-conversation-tools">
            <span>{messages.length} message{messages.length > 1 ? "s" : ""} dans cette session</span>
            <button type="button" onClick={() => { setMessages([]); setError(""); setCopiedIndex(null); }}>Effacer la conversation</button>
          </div>
          <div className="pactor-ai-conversation" aria-live="polite">
            {messages.map((message, index) => (
              <article className={"pactor-ai-message " + (message.role === "user" ? "is-user" : "is-assistant")} key={index}>
                {message.role === "assistant" && <span className="pactor-ai-message-mark" aria-hidden="true">P</span>}
                <div>
                  <span className="pactor-ai-message-label">{message.role === "user" ? "VOUS" : "PACTOR-AI"}</span>
                  <p>{message.content}</p>
                  {message.role === "assistant" && <button type="button" className="pactor-ai-copy" onClick={() => void copyAnswer(message.content, index)}>{copiedIndex === index ? "Copié" : "Copier la réponse"}</button>}
                </div>
              </article>
            ))}
            {busy && <div className="pactor-ai-thinking" role="status"><span /><span /><span /> PACTOR-AI analyse votre demande…</div>}
            <div ref={conversationEndRef} />
          </div>
        </>
      )}

      {error && <div className="pactor-ai-error" role="alert">{error}</div>}
      {configurationMissing && <p className="pactor-ai-config-note">L’interface est prête, mais le moteur de génération n’est pas encore configuré sur le serveur. Aucun secret ne doit être placé dans le navigateur.</p>}

      <form className="pactor-ai-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
        <label className="sr-only" htmlFor="pactor-ai-prompt">Votre message à PACTOR-AI</label>
        <textarea id="pactor-ai-prompt" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Posez une question sur votre activité ou sur PACTORA…" rows={2} maxLength={2_000} disabled={busy} />
        <div className="pactor-ai-composer-foot"><span>{draft.length}/2 000 · Une question à la fois</span><button type="submit" disabled={busy || !draft.trim()}> {busy ? "Analyse…" : "Envoyer"} <span aria-hidden="true">↗</span></button></div>
      </form>
      <p className="pactor-ai-disclaimer">Les réponses sont générées par IA et peuvent contenir des erreurs. Les données présentées sont limitées à cette organisation. Les actions automatiques et la lecture du contenu intégral des fichiers ne sont pas activées dans cette première version.</p>
    </section>
  );
}
