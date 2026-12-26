"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { listOfflineDrafts, saveOfflineDraft, getOfflineDraft, deleteOfflineDraft, setOfflineDraftCloudRevision, type OfflineDraft, type OfflineDraftKind } from "@/lib/offline/drafts";
import { listCloudOfflineSalesDraftsAction, syncOfflineSalesDraftAction, deleteCloudOfflineSalesDraftAction, type CloudOfflineSalesDraft } from "./actions";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { createSalesDocumentAction, type SalesDocumentActionState } from "./actions";

type Line = { description: string; quantity: string; unitPrice: string; taxRate: string };
type SalesDraftPayload = { contactId: string; documentType: string; issueDate: string; dueDate: string; currency: string; notes: string; lines: Line[] };
const initialState: SalesDocumentActionState = {};
export function CreateSalesDocumentForm({ organizationId, userId, contacts, currencyCode, today }: { organizationId: string; userId: string; contacts: { id: string; display_name: string; kind: string }[]; currencyCode: string; today: string }) {
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", unitPrice: "0", taxRate: "0" }]);
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<SalesDocumentActionState>(initialState);
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraft<SalesDraftPayload>[]>([]);
  const [cloudDrafts, setCloudDrafts] = useState<CloudOfflineSalesDraft[]>([]);
  const [offlineDraftId, setOfflineDraftId] = useState<string | undefined>();
  const [offlineRevision, setOfflineRevision] = useState<number | undefined>();
  const [offlineMessage, setOfflineMessage] = useState<string>("Initialisation du coffre local…");
  const [draftChangeVersion, setDraftChangeVersion] = useState(0);
  const lastAutoSavedVersion = useRef(0);
  const autoSaveInFlight = useRef(false);
  const scope = useMemo(() => ({ organizationId, userId }), [organizationId, userId]);

  useEffect(() => {
    let active = true;
    listOfflineDrafts(scope).then((drafts) => {
      if (!active) return;
      setOfflineDrafts(drafts as OfflineDraft<SalesDraftPayload>[]);
      setOfflineMessage("Coffre local prêt sur cet appareil.");
    }).catch(() => {
      if (active) setOfflineMessage("Coffre local indisponible dans ce navigateur.");
    });
    listCloudOfflineSalesDraftsAction(organizationId).then((result) => {
      if (!active) return;
      if ("drafts" in result) setCloudDrafts(result.drafts);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [scope, organizationId]);
  const linesPayload = useMemo(() => JSON.stringify(lines.map((line) => ({
    description: line.description,
    quantity: Number(line.quantity),
    unit_price_minor: Number(line.unitPrice),
    tax_rate: Number(line.taxRate),
  }))), [lines]);

  async function saveDocument() {
    const form = formRef.current;
    if (!form) throw new Error("Le formulaire est indisponible.");
    if (!form.reportValidity()) { setState({ error: "Vérifiez les champs obligatoires." }); throw new Error("Vérifiez les champs obligatoires."); }
    const result = await createSalesDocumentAction({}, new FormData(form));
    setState(result);
    if (result.error) throw new Error(result.error);
  }

  async function saveOffline() {
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    const documentType = String(data.get("documentType") ?? "invoice");
    const kind: OfflineDraftKind = documentType === "quote" ? "quote" : documentType === "purchase_order" ? "purchase_order" : documentType === "delivery_note" ? "delivery_note" : documentType === "proforma" ? "proforma" : "invoice";
    const payload: SalesDraftPayload = {
      contactId: String(data.get("contactId") ?? ""),
      documentType,
      issueDate: String(data.get("issueDate") ?? today),
      dueDate: String(data.get("dueDate") ?? ""),
      currency: String(data.get("currency") ?? currencyCode),
      notes: String(data.get("notes") ?? ""),
      lines,
    };
    try {
      const saved = await saveOfflineDraft({ scope, id: offlineDraftId, expectedRevision: offlineRevision, kind, title: `${documentType} · ${payload.issueDate}`, payload });
      setOfflineDraftId(saved.id);
      setOfflineRevision(saved.local_revision);
      lastAutoSavedVersion.current = draftChangeVersion;
      setOfflineDrafts(await listOfflineDrafts(scope) as OfflineDraft<SalesDraftPayload>[]);
      setOfflineMessage(`Brouillon conservé sur cet appareil · révision ${saved.local_revision}.`);
    } catch (error) {
      setOfflineMessage(error instanceof Error ? error.message : "La sauvegarde locale a échoué.");
    }
  }

  useEffect(() => {
    if (draftChangeVersion === 0 || draftChangeVersion <= lastAutoSavedVersion.current) return;
    const versionToSave = draftChangeVersion;
    const timer = window.setTimeout(async () => {
      if (autoSaveInFlight.current) {
        setDraftChangeVersion((version) => version + 1);
        return;
      }
      const form = formRef.current;
      if (!form) return;
      autoSaveInFlight.current = true;
      try {
        const data = new FormData(form);
        const documentType = String(data.get("documentType") ?? "invoice");
        const kind: OfflineDraftKind = documentType === "quote" ? "quote" : documentType === "purchase_order" ? "purchase_order" : documentType === "delivery_note" ? "delivery_note" : documentType === "proforma" ? "proforma" : "invoice";
        const payload: SalesDraftPayload = {
          contactId: String(data.get("contactId") ?? ""),
          documentType,
          issueDate: String(data.get("issueDate") ?? today),
          dueDate: String(data.get("dueDate") ?? ""),
          currency: String(data.get("currency") ?? currencyCode),
          notes: String(data.get("notes") ?? ""),
          lines,
        };
        const saved = await saveOfflineDraft({
          scope, id: offlineDraftId, expectedRevision: offlineRevision, kind,
          title: `${documentType} · ${payload.issueDate}`, payload,
        });
        lastAutoSavedVersion.current = versionToSave;
        setOfflineDraftId(saved.id);
        setOfflineRevision(saved.local_revision);
        setOfflineDrafts(await listOfflineDrafts(scope) as OfflineDraft<SalesDraftPayload>[]);
        setOfflineMessage(`Brouillon sauvegardé automatiquement · révision locale ${saved.local_revision}.`);
      } catch (error) {
        setOfflineMessage(error instanceof Error ? error.message : "La sauvegarde automatique a échoué.");
      } finally {
        autoSaveInFlight.current = false;
        if (draftChangeVersion > versionToSave) setDraftChangeVersion((version) => version + 1);
      }
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [draftChangeVersion, lines, scope, offlineDraftId, offlineRevision, today, currencyCode]);

  async function syncOffline(id: string) {
    try {
      const draft = await getOfflineDraft<SalesDraftPayload>(scope, id);
      if (!draft) { setOfflineMessage("Ce brouillon local est introuvable."); return; }
      const result = await syncOfflineSalesDraftAction({
        id: draft.id,
        organizationId,
        kind: draft.draft_type,
        title: draft.title,
        payload: draft.payload,
        expectedCloudRevision: draft.cloud_revision,
      });
      if ("error" in result) { setOfflineMessage(result.error); return; }
      const marked = await setOfflineDraftCloudRevision({
        scope, id: draft.id, expectedLocalRevision: draft.local_revision, cloudRevision: result.revision,
      });
      if (!marked) {
        setOfflineMessage("Le brouillon a changé pendant la synchronisation. Enregistrez-le à nouveau avant de resynchroniser.");
        return;
      }
      setOfflineDrafts(await listOfflineDrafts(scope) as OfflineDraft<SalesDraftPayload>[]);
      const remote = await listCloudOfflineSalesDraftsAction(organizationId);
      if ("drafts" in remote) setCloudDrafts(remote.drafts);
      setOfflineMessage(`Copie cloud synchronisée · révision serveur ${result.revision}.`);
    } catch (error) {
      setOfflineMessage(error instanceof Error ? error.message : "La synchronisation a échoué.");
    }
  }

  async function removeLocalDraft(id: string) {
    if (!window.confirm("Supprimer définitivement ce brouillon de cet appareil ?")) return;
    try {
      await deleteOfflineDraft(scope, id);
      if (offlineDraftId === id) { setOfflineDraftId(undefined); setOfflineRevision(undefined); }
      setOfflineDrafts(await listOfflineDrafts(scope) as OfflineDraft<SalesDraftPayload>[]);
      setOfflineMessage("Brouillon supprimé de cet appareil.");
    } catch (error) {
      setOfflineMessage(error instanceof Error ? error.message : "La suppression locale a échoué.");
    }
  }

  async function removeCloudDraft(id: string) {
    if (!window.confirm("Supprimer définitivement la copie cloud de ce brouillon ?")) return;
    const result = await deleteCloudOfflineSalesDraftAction({ id, organizationId });
    if ("error" in result) { setOfflineMessage(result.error); return; }
    const remote = await listCloudOfflineSalesDraftsAction(organizationId);
    if ("drafts" in remote) setCloudDrafts(remote.drafts);
    setOfflineMessage("Copie cloud supprimée.");
  }

  async function restoreCloud(id: string) {
    const remote = cloudDrafts.find((draft) => draft.id === id);
    if (!remote) return;
    try {
      const local = await getOfflineDraft<SalesDraftPayload>(scope, id);
      if (local && !window.confirm("Une copie locale existe déjà. Restaurer la version cloud remplacera son contenu local. Continuer ?")) return;
      const saved = await saveOfflineDraft({
        scope,
        id,
        expectedRevision: local?.local_revision ?? 0,
        kind: remote.draft_type,
        title: remote.title,
        payload: remote.payload as SalesDraftPayload,
      });
      const marked = await setOfflineDraftCloudRevision({
        scope, id, expectedLocalRevision: saved.local_revision, cloudRevision: remote.revision,
      });
      if (!marked) { setOfflineMessage("La copie locale a changé pendant la restauration."); return; }
      setOfflineDraftId(saved.id);
      setOfflineRevision(saved.local_revision);
      setLines((remote.payload as SalesDraftPayload).lines);
      const form = formRef.current;
      if (form) {
        const payload = remote.payload as SalesDraftPayload;
        const fields: Record<string, string> = { contactId: payload.contactId, documentType: payload.documentType, issueDate: payload.issueDate, dueDate: payload.dueDate, currency: payload.currency, notes: payload.notes };
        for (const [name, value] of Object.entries(fields)) {
          const field = form.elements.namedItem(name);
          if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) field.value = value;
        }
      }
      setOfflineDrafts(await listOfflineDrafts(scope) as OfflineDraft<SalesDraftPayload>[]);
      setOfflineMessage(`Brouillon cloud restauré · révision serveur ${remote.revision}.`);
    } catch (error) {
      setOfflineMessage(error instanceof Error ? error.message : "La restauration cloud a échoué.");
    }
  }

  async function restoreOffline(id: string) {
    try {
      const draft = await getOfflineDraft<SalesDraftPayload>(scope, id);
      if (!draft || !formRef.current) { setOfflineMessage("Ce brouillon local est introuvable."); return; }
      const form = formRef.current;
      const fields: Record<string, string> = { contactId: draft.payload.contactId, documentType: draft.payload.documentType, issueDate: draft.payload.issueDate, dueDate: draft.payload.dueDate, currency: draft.payload.currency, notes: draft.payload.notes };
      for (const [name, value] of Object.entries(fields)) {
        const field = form.elements.namedItem(name);
        if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement) field.value = value;
      }
      setLines(draft.payload.lines);
      setOfflineDraftId(draft.id);
      setOfflineRevision(draft.local_revision);
      setState({});
      setOfflineMessage(`Brouillon restauré · révision ${draft.local_revision}.`);
    } catch (error) {
      setOfflineMessage(error instanceof Error ? error.message : "La restauration a échoué.");
    }
  }

  function updateLine(index: number, key: keyof Line, value: string) {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, [key]: value } : line));
  }

  return (
    <form ref={formRef} className="sales-form" onChange={() => setDraftChangeVersion((version) => version + 1)} onSubmit={(event) => event.preventDefault()}>
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="lines" value={linesPayload} />
      <div className="sales-form-grid">
        <label>Client / fournisseur<select name="contactId" defaultValue=""><option value="">Sans contact associé</option>{contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.display_name}</option>)}</select></label>
        <label>Type de document<select name="documentType" defaultValue="invoice"><option value="invoice">Facture</option><option value="quote">Devis</option><option value="proforma">Facture pro forma</option><option value="purchase_order">Bon de commande</option><option value="delivery_note">Bon de livraison</option></select></label>
        <div className="document-number-note"><span className="eyebrow">NUMÉROTATION</span><strong>Automatique et sécurisée</strong><span>Attribuée par l’organisation lors de l’enregistrement.</span></div>
        <label>Date d&apos;émission<input name="issueDate" type="date" defaultValue={today} required /></label>
        <label>Échéance<input name="dueDate" type="date" /></label>
        <label>Devise<select name="currency" defaultValue={currencyCode}><option value="XOF">XOF — FCFA</option><option value="EUR">EUR — Euro</option><option value="USD">USD — Dollar US</option><option value="GBP">GBP — Livre sterling</option><option value="CAD">CAD — Dollar canadien</option><option value="CHF">CHF — Franc suisse</option>{!["XOF", "EUR", "USD", "GBP", "CAD", "CHF"].includes(currencyCode) && <option value={currencyCode}>{currencyCode}</option>}</select></label>
      </div>
      <div className="sales-lines-heading"><div><p className="eyebrow">DÉTAIL DU DOCUMENT</p><h3>Lignes et prestations</h3></div><button type="button" className="add-line-button" onClick={() => setLines((current) => [...current, { description: "", quantity: "1", unitPrice: "0", taxRate: "0" }])}>＋ Ajouter une ligne</button></div>
      <div className="sales-lines">
        {lines.map((line, index) => (
          <div className="sales-line" key={index}>
            <label className="line-description">Désignation<input value={line.description} onChange={(event) => updateLine(index, "description", event.target.value)} placeholder="Prestation, produit…" required maxLength={500} /></label>
            <label>Quantité<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => updateLine(index, "quantity", event.target.value)} required /></label>
            <label>Prix unitaire (unité mineure)<input type="number" min="0" step="1" value={line.unitPrice} onChange={(event) => updateLine(index, "unitPrice", event.target.value)} required /></label>
            <label>Taxe %<input type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => updateLine(index, "taxRate", event.target.value)} required /></label>
            {lines.length > 1 && <button type="button" className="remove-line-button" aria-label={`Supprimer la ligne ${index + 1}`} onClick={() => setLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}>×</button>}
          </div>
        ))}
      </div>
      <label className="sales-notes-label">Notes<textarea name="notes" rows={3} maxLength={10000} placeholder="Conditions, précisions ou modalités…" /></label>
      <section className="offline-draft-panel" aria-label="Brouillons hors ligne">
        <div><p className="eyebrow">COFFRE LOCAL · POWER SYNC SQLITE</p><strong>Continuer même sans connexion</strong><p role="status">{offlineMessage}</p><p className="offline-storage-notice">Les contenus des brouillons sont chiffrés en AES-GCM avec une clé non exportable conservée dans le trousseau du navigateur. Ne supprimez pas les données du site : la perte de cette clé rendrait les copies locales illisibles.</p></div>
        <button type="button" className="quiet-button" onClick={saveOffline}>Enregistrer sur cet appareil</button>
        {offlineDrafts.length > 0 && <div className="offline-draft-list"><span>Restaurer un brouillon local</span>{offlineDrafts.slice(0, 5).map((draft) => <span className="offline-draft-entry" key={draft.id}><button type="button" onClick={() => restoreOffline(draft.id)}>{draft.title} · local v{draft.local_revision}</button><button type="button" onClick={() => syncOffline(draft.id)}>{draft.cloud_revision > 0 ? `Resynchroniser · cloud v${draft.cloud_revision}` : "Synchroniser vers le cloud"}</button><button type="button" onClick={() => removeLocalDraft(draft.id)} aria-label={`Supprimer ${draft.title} de cet appareil`}>Supprimer local</button></span>)}</div>}
        {cloudDrafts.length > 0 && <div className="offline-draft-list"><span>Brouillons disponibles dans votre espace cloud</span>{cloudDrafts.slice(0, 5).map((draft) => <span className="offline-draft-entry" key={draft.id}><button type="button" onClick={() => restoreCloud(draft.id)}>Restaurer {draft.title} · cloud v{draft.revision}</button><button type="button" onClick={() => removeCloudDraft(draft.id)}>Supprimer cloud</button></span>)}</div>}
      </section>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <div className="auth-success" role="status"><p>{state.success}</p>{state.documentId && <Link href={`/app/${organizationId}/documents/${state.documentId}`}>Ouvrir le document créé ↗</Link>}</div>}
      <GlassActionButton material="tinted" className="pactora-action-button relative bg-[#6848d8] text-white" resetAfter={2200} pendingLabel="Enregistrement" successLabel="Brouillon enregistré" errorLabel="Réessayer" onAction={saveDocument}>Enregistrer le brouillon</GlassActionButton>
    </form>
  );
}
