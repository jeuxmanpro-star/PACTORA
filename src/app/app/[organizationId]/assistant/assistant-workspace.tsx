"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PACTOR_AI_CONSENT_VERSION, shouldSubmitPactorAIOnEnter } from "@/lib/pactor-ai-shared";

type Message = { role: "user" | "assistant"; content: string };
type AssistantDocument = { versionId: string; title: string; filename: string; versionNumber: number; mimeType: string };
const suggestions = ["Fais le point sur mes ventes et mes dépenses.", "Quels documents récents dois-je surveiller ?", "Explique-moi comment mieux utiliser PACTORA.", "Quels indicateurs dois-je suivre cette semaine ?"];
const dataNotice = "Le nom de l’organisation, sa devise, vos messages et un instantané limité des ventes et dépenses sont transmis au fournisseur IA configuré. Si vous sélectionnez un document, son texte extrait est également transmis pour cette question. Les coordonnées personnelles et les fichiers non sélectionnés ne sont pas inclus. N’envoyez pas de secrets, mots de passe ou données de paiement.";

export function AssistantWorkspace({ organizationId, organizationName, currency, canManageAi, aiEnabled, providerConfigured, modelName, documents }: {
  organizationId: string; organizationName: string; currency: string; canManageAi: boolean; aiEnabled: boolean; providerConfigured: boolean; modelName: string | null; documents: AssistantDocument[];
}) {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [documentVersionId, setDocumentVersionId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [consentError, setConsentError] = useState("");
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const cancelRequestedRef = useRef(false);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [messages, busy]);

  async function updateConsent(enabled: boolean) {
    if (!canManageAi || consentBusy) return;
    setConsentBusy(true); setConsentError("");
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/assistant/consent", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled, consentVersion: PACTOR_AI_CONSENT_VERSION }),
        cache: "no-store", signal: AbortSignal.timeout(15_000),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : "Impossible de modifier le consentement.");
      if (!enabled) setMessages([]);
      setConsentChecked(false); router.refresh();
    } catch (cause) { setConsentError(cause instanceof Error ? cause.message : "Impossible de modifier le consentement."); }
    finally { setConsentBusy(false); }
  }

  function stopGeneration() {
    if (!requestControllerRef.current) return;
    cancelRequestedRef.current = true;
    requestControllerRef.current.abort();
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || busy || !aiEnabled || !providerConfigured || message.length > 2_000) return;
    const history = messages.slice(-8);
    setMessages((current) => [...current, { role: "user", content: message }]);
    setDraft(""); setBusy(true); setError("");
    const controller = new AbortController();
    requestControllerRef.current = controller;
    cancelRequestedRef.current = false;
    const timeoutId = window.setTimeout(() => controller.abort(), 30_000);
    try {
      const response = await fetch("/api/organizations/" + organizationId + "/assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history, consentVersion: PACTOR_AI_CONSENT_VERSION, documentVersionId: documentVersionId || null }),
        cache: "no-store", signal: controller.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const retry = Number(payload.retryAfterSeconds);
        const suffix = response.status === 429 && Number.isFinite(retry) && retry > 0 ? " Réessayez dans " + retry + " secondes." : "";
        throw new Error((typeof payload.error === "string" ? payload.error : "Réponse indisponible.") + suffix);
      }
      if (typeof payload.answer !== "string" || !payload.answer.trim()) throw new Error("Réponse vide du moteur IA.");
      setMessages((current) => [...current, { role: "assistant", content: payload.answer }]);
    } catch (cause) {
      setMessages((current) => {
        const index = current.map((item) => item.role === "user" && item.content === message).lastIndexOf(true);
        return index < 0 ? current : current.filter((_, itemIndex) => itemIndex !== index);
      });
      setDraft(message);
      setError(cancelRequestedRef.current ? "Analyse interrompue. Votre message est conservé : vous pouvez le modifier ou réessayer." : cause instanceof Error && cause.name === "AbortError" ? "Le moteur met trop de temps à répondre. Votre message est conservé : vous pouvez réessayer." : cause instanceof Error ? cause.message : "Impossible de joindre PACTOR-AI. Votre message est conservé : vous pouvez réessayer.");
    } finally {
      window.clearTimeout(timeoutId);
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      setBusy(false);
    }
  }

  async function copyAnswer(content: string, index: number) {
    try { await navigator.clipboard.writeText(content); setCopiedIndex(index); setError(""); }
    catch { setError("La copie n’est pas disponible dans ce navigateur. Vous pouvez sélectionner le texte manuellement."); }
  }

  const status = aiEnabled && providerConfigured ? "Activé pour l’organisation" : aiEnabled ? "Moteur indisponible" : "Activation requise";
  return (
    <section className="pactor-ai-workspace" aria-label="Assistant PACTOR-AI" aria-busy={busy}>
      <header className="pactor-ai-card-head">
        <div className="pactor-ai-avatar" aria-hidden="true"><span>P</span><i /></div>
        <div className="pactor-ai-head-copy"><div className="pactor-ai-title-row">
          <h2>PACTOR-AI <span>CORE</span></h2><span className={"pactor-ai-status" + (aiEnabled && providerConfigured ? " is-enabled" : "")}><i /> {status}</span>
        </div><p>{organizationName} · Devise de référence : {currency}</p></div>
        <span className="pactor-ai-readonly">LECTURE SEULE</span>
        {modelName ? <span className="pactor-ai-model" title="Identifiant exact du modèle configuré côté serveur">MODÈLE · {modelName}</span> : null}
        {canManageAi && aiEnabled && <button type="button" className="pactor-ai-disable" onClick={() => void updateConsent(false)} disabled={consentBusy}>{consentBusy ? "…" : "Désactiver"}</button>}
      </header>

      {!aiEnabled ? <section className="pactor-ai-activation" aria-labelledby="pactor-ai-activation-title">
        <p className="pactor-ai-eyebrow">ACTIVATION ORGANISATIONNELLE</p><h2 id="pactor-ai-activation-title">PACTOR-AI est désactivé pour cet espace.</h2><p>{dataNotice}</p>
        {canManageAi && providerConfigured ? <>
          <label className="pactor-ai-consent"><input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)} />
            <span>En tant que propriétaire ou administrateur, j’autorise le fournisseur IA configuré à traiter les messages et cet instantané limité des données de l’organisation pour générer les réponses. Je comprends que les réponses peuvent être inexactes et qu’aucune action métier n’est exécutée.</span>
          </label>
          <div className="pactor-ai-activation-actions"><button type="button" className="pactor-ai-activate" onClick={() => void updateConsent(true)} disabled={!consentChecked || consentBusy}>{consentBusy ? "Activation…" : "Activer PACTOR-AI pour l’organisation"}</button></div>
        </> : canManageAi ? <p className="pactor-ai-config-note">Le moteur IA n’est pas configuré côté serveur. Aucun message ni aucune donnée ne sera transmis. Configurez l’URL et le nom du modèle côté serveur. La clé API est facultative pour un moteur auto-hébergé.</p> : <p className="pactor-ai-config-note">Seul un propriétaire ou administrateur de l’organisation peut activer le traitement par le fournisseur IA. Aucune donnée n’est envoyée tant que cette activation n’a pas eu lieu.</p>}
      </section> : !providerConfigured ? <p className="pactor-ai-config-note" role="status">PACTOR-AI est autorisé par l’organisation, mais le moteur n’est pas configuré côté serveur. Aucune requête n’est envoyée.</p> : <>
        <p className="pactor-ai-data-notice">{dataNotice}</p>
        <div className="pactor-ai-document-context"><label htmlFor="pactor-ai-document">Document à analyser (facultatif)</label><select id="pactor-ai-document" value={documentVersionId} onChange={(event) => setDocumentVersionId(event.target.value)} disabled={busy}><option value="">Aucun document — contexte métier uniquement</option>{documents.map((document) => <option key={document.versionId} value={document.versionId}>{document.title} · v{document.versionNumber} · {document.filename}</option>)}</select><small>Les documents sont lus depuis le coffre privé après vérification des droits de votre organisation. PDF, TXT et CSV sont pris en charge dans cette première version.</small></div>
        {messages.length === 0 ? <div className="pactor-ai-welcome">
          <span className="pactor-ai-orbit" aria-hidden="true"><i /><b /><em /></span><p className="pactor-ai-eyebrow">VOTRE ASSISTANT MÉTIER</p>
          <h2>Bonjour. Que souhaitez-vous comprendre ?</h2><p>Je peux analyser les ventes et les dépenses enregistrées, expliquer les indicateurs et vous guider dans les modules de PACTORA.</p>
          <div className="pactor-ai-suggestions">{suggestions.map((item) => <button type="button" key={item} onClick={() => void send(item)} disabled={busy}>{item}<span aria-hidden="true">↗</span></button>)}</div>
        </div> : <>
          <div className="pactor-ai-conversation-tools"><span>{messages.length} message{messages.length > 1 ? "s" : ""} dans cette session</span><button type="button" onClick={() => { setMessages([]); setError(""); setCopiedIndex(null); }} disabled={busy}>Effacer la conversation</button></div>
          <div className="pactor-ai-conversation" aria-live="polite">{messages.map((message, index) => <article className={"pactor-ai-message " + (message.role === "user" ? "is-user" : "is-assistant")} key={index}>
            {message.role === "assistant" && <span className="pactor-ai-message-mark" aria-hidden="true">P</span>}
            <div><span className="pactor-ai-message-label">{message.role === "user" ? "VOUS" : "PACTOR-AI"}</span><p>{message.content}</p>
              {message.role === "assistant" && <button type="button" className="pactor-ai-copy" onClick={() => void copyAnswer(message.content, index)}>{copiedIndex === index ? "Copié" : "Copier la réponse"}</button>}
            </div>
          </article>)}{busy && <div className="pactor-ai-thinking" role="status"><span /><span /><span /> PACTOR-AI analyse votre demande… <button type="button" className="pactor-ai-stop" onClick={stopGeneration}>Arrêter</button></div>}<div ref={endRef} /></div>
        </>}
        {error && <div className="pactor-ai-error" role="alert">{error}</div>}
        <form className="pactor-ai-composer" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
          <label className="sr-only" htmlFor="pactor-ai-prompt">Votre message à PACTOR-AI</label>
          <textarea id="pactor-ai-prompt" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (shouldSubmitPactorAIOnEnter({ key: event.key, shiftKey: event.shiftKey, isComposing: event.nativeEvent.isComposing })) { event.preventDefault(); void send(draft); } }} placeholder="Posez une question sur votre activité ou sur PACTORA…" rows={2} maxLength={2_000} disabled={busy} aria-describedby="pactor-ai-composer-hint" />
          <div className="pactor-ai-composer-foot"><span id="pactor-ai-composer-hint">{draft.length}/2 000 · Entrée pour envoyer · Maj+Entrée pour un saut de ligne</span><button type="submit" disabled={busy || !draft.trim()}>{busy ? "Analyse…" : "Envoyer"} <span aria-hidden="true">↗</span></button></div>
        </form>
        <p className="pactor-ai-disclaimer">Les réponses sont générées par IA et peuvent contenir des erreurs. Les données présentées sont limitées à cette organisation. Les actions automatiques ne sont pas activées. La lecture documentaire est limitée au fichier explicitement sélectionné et autorisé.</p>
      </>}
      {consentError && <div className="pactor-ai-error" role="alert">{consentError}</div>}
    </section>
  );
}
