"use client";

import { useState, useTransition, type ChangeEvent, type CSSProperties } from "react";
import {
  documentKinds, documentKindMeta, documentStyleIds, documentStyleLabels, duplicateDocumentTemplate,
  getDefaultDocumentTemplate, getDocumentStylePalette, getDocumentStyleProfile, validateDocumentTemplate,
  type DocumentDesignBlock, type DocumentKind, type DocumentStyleId, type DocumentTemplate,
} from "@/lib/document-design";
import { archiveDocumentTemplateAction, saveDocumentTemplateAction } from "../studio-actions";
import styles from "./document-design-studio.module.css";
import { DocumentDesignBlockView } from "@/components/documents/document-design-block";

function cssPalette(template: DocumentTemplate): CSSProperties {
  return {
    "--doc-primary": template.palette.primary,
    "--doc-accent": template.palette.accent,
    "--doc-text": template.palette.text,
    "--doc-muted": template.palette.muted,
    "--doc-surface": template.palette.surface,
    "--doc-border": template.palette.border,
    "--doc-heading-font": template.typography.headingFont,
    "--doc-body-font": template.typography.bodyFont,
    "--doc-heading-size": `${template.typography.headingSize}px`,
    "--doc-body-size": `${template.typography.bodySize}px`,
    "--doc-line-height": template.typography.lineHeight,
    "--doc-page-bg": template.page.background,
    "--doc-margin": `${template.page.margin}mm`,
  } as CSSProperties;
}
function safeBlockId() { return `custom-${crypto.randomUUID()}`; }

export function DocumentDesignStudio({ organizationId, templates: initialTemplates, canManage }: { organizationId: string; templates: DocumentTemplate[]; canManage: boolean }) {
  const [templates, setTemplates] = useState(initialTemplates);
  const [template, setTemplate] = useState<DocumentTemplate>(initialTemplates[0] ?? getDefaultDocumentTemplate("invoice"));
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function update<K extends keyof DocumentTemplate>(key: K, value: DocumentTemplate[K]) {
    setTemplate((current) => ({ ...current, [key]: value }));
  }
  function updateNested<K extends "page" | "palette" | "typography" | "visibility" | "layout">(key: K, value: DocumentTemplate[K]) {
    setTemplate((current) => ({ ...current, [key]: value }));
  }
  function createForType(kind: DocumentKind) {
    const existing = templates.find((item) => item.documentType === kind);
    setTemplate(existing ?? getDefaultDocumentTemplate(kind));
    setMessage(existing ? "Modèle existant chargé." : "Nouveau modèle de départ créé. Personnalisez-le puis enregistrez-le.");
  }
  function duplicate() {
    const copy = duplicateDocumentTemplate(template);
    setTemplate(copy);
    setMessage("Copie locale créée. Enregistrez-la pour l’ajouter à votre bibliothèque.");
  }
  function addBlock(kind: DocumentDesignBlock["kind"]) {
    const order = template.blocks.length;
    const block: DocumentDesignBlock = {
      id: safeBlockId(), kind, title: kind === "heading" ? "Nouvelle section" : "Bloc personnalisé",
      content: kind === "signature" ? "Nom et qualité du signataire" : kind === "table" ? "Colonne 1 | Colonne 2\nValeur 1 | Valeur 2" : kind === "chart" ? JSON.stringify({ labels: ["Janvier", "Février", "Mars"], values: [12, 18, 15] }) : kind === "timeline" ? "2026-01-01 | Première étape | Description" : "",
      enabled: true, order,
    };
    update("blocks", [...template.blocks, block]);
  }
  function updateBlock(index: number, patch: Partial<DocumentDesignBlock>) {
    update("blocks", template.blocks.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  function moveBlock(index: number, direction: -1 | 1) {
    const next = [...template.blocks];
    const target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    update("blocks", next.map((item, order) => ({ ...item, order })));
  }
  function changeStyle(styleId: DocumentStyleId) {
    const profile = getDocumentStyleProfile(styleId);
    setTemplate((current) => ({
      ...current,
      styleId,
      palette: getDocumentStylePalette(styleId),
      layout: { ...current.layout, ...profile.layout },
      typography: profile.typography,
    }));
  }
  function save() {
    const parsed = (() => { try { return validateDocumentTemplate(template); } catch { return null; } })();
    if (!parsed) { setMessage("Le modèle contient des paramètres invalides. Vérifiez le nom, les couleurs et les blocs."); return; }
    const form = new FormData();
    form.set("organizationId", organizationId);
    form.set("template", JSON.stringify(parsed));
    startTransition(async () => {
      const result = await saveDocumentTemplateAction(form);
      setMessage(result.success ?? result.error ?? "Enregistrement terminé.");
      if (result.id) {
        const saved = { ...parsed, id: result.id };
        setTemplate(saved);
        setTemplates((current) => [...current.filter((item) => item.id !== result.id), saved]);
      }
    });
  }
  function archive() {
    if (!template.id) return;
    const form = new FormData();
    form.set("organizationId", organizationId);
    form.set("templateId", template.id);
    startTransition(async () => {
      const result = await archiveDocumentTemplateAction(form);
      setMessage(result.success ?? result.error ?? "Archivage terminé.");
      if (result.success) {
        const next = templates.filter((item) => item.id !== template.id);
        setTemplates(next);
        setTemplate(next[0] ?? getDefaultDocumentTemplate("invoice"));
      }
    });
  }
  function exportTemplate() {
    const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pactora-${template.documentType}-template.json`;
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Configuration JSON exportée.");
  }
  async function importTemplate(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 65536) { setMessage("Fichier trop volumineux. Limite : 64 Kio."); return; }
    try {
      const imported = validateDocumentTemplate(JSON.parse(await file.text()));
      setTemplate({ ...imported, id: undefined, isDefault: false });
      setMessage("Modèle importé localement. Vérifiez l’aperçu avant de l’enregistrer.");
    } catch {
      setMessage("Import refusé : fichier JSON ou configuration de modèle invalide.");
    }
  }

  const meta = documentKindMeta[template.documentType];
  const enabledBlocks = template.blocks.filter((block) => block.enabled && (!meta.sections.includes(block.id) || block.content.trim())).sort((a, b) => a.order - b.order);
  const thermal = template.page.size === "thermal" || template.documentType === "receipt";

  return <div className={styles.studio}>
    <section className={styles.library}>
      <div className={styles.libraryHeading}><div><p className="eyebrow">BIBLIOTHÈQUE DE MODÈLES</p><h2>Des identités par document.</h2></div><span>{templates.length} modèle(s) enregistré(s)</span></div>
      <div className={styles.libraryControls}>
        <label>Type de document
          <select value={template.documentType} onChange={(event) => createForType(event.target.value as DocumentKind)}>
            {documentKinds.map((kind) => <option key={kind} value={kind}>{documentKindMeta[kind].label}</option>)}
          </select>
        </label>
        <label>Modèle enregistré
          <select value={template.id ?? ""} onChange={(event) => {
            const next = templates.find((item) => item.id === event.target.value);
            if (next) { setTemplate(next); setMessage(""); }
            else setTemplate(getDefaultDocumentTemplate(template.documentType));
          }}>
            <option value="">Modèle de départ · non enregistré</option>
            {templates.map((item) => <option key={item.id} value={item.id}>{documentKindMeta[item.documentType].label} — {item.name}{item.isDefault ? " · par défaut" : ""}</option>)}
          </select>
        </label>
        <button type="button" className={styles.secondaryButton} onClick={duplicate} disabled={!canManage}>Dupliquer</button>
      </div>
      <p className={styles.purpose}><strong>{meta.label} :</strong> {meta.purpose}</p>
    </section>

    <div className={styles.editorGrid}>
      <section className={styles.editor}>
        <div className={styles.sectionHeading}><div><p className="eyebrow">ÉDITEUR DE STYLE</p><h2>Composez votre document.</h2></div><span>01 / 03</span></div>
        <label className={styles.field}>Nom du modèle
          <input value={template.name} maxLength={80} onChange={(event) => update("name", event.target.value)} disabled={!canManage}/>
        </label>
        <label className={styles.field}>Identité visuelle prédéfinie
          <select value={template.styleId} onChange={(event) => changeStyle(event.target.value as DocumentStyleId)} disabled={!canManage}>
            {documentStyleIds.map((style) => <option key={style} value={style}>{documentStyleLabels[style]}</option>)}
          </select>
        </label>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Format papier
            <select value={template.page.size} onChange={(event) => updateNested("page", { ...template.page, size: event.target.value as DocumentTemplate["page"]["size"] })} disabled={!canManage}>
              <option value="A4">A4</option><option value="A5">A5</option><option value="A3">A3</option><option value="thermal">Ticket thermique</option>
            </select>
          </label>
          <label className={styles.field}>Orientation
            <select value={template.page.orientation} onChange={(event) => updateNested("page", { ...template.page, orientation: event.target.value as DocumentTemplate["page"]["orientation"] })} disabled={!canManage}>
              <option value="portrait">Portrait</option><option value="landscape">Paysage</option>
            </select>
          </label>
        </div>
        <label className={styles.field}>Marges · {template.page.margin} mm
          <input type="range" min="4" max="32" value={template.page.margin} onChange={(event) => updateNested("page", { ...template.page, margin: Number(event.target.value) })} disabled={!canManage}/>
        </label>
        <label className={styles.field}>Fond de page
          <input type="color" value={template.page.background} onChange={(event) => updateNested("page", { ...template.page, background: event.target.value })} disabled={!canManage}/>
        </label>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Style d’en-tête
            <select value={template.layout.headerStyle} onChange={(event) => updateNested("layout", { ...template.layout, headerStyle: event.target.value as DocumentTemplate["layout"]["headerStyle"] })} disabled={!canManage}>
              <option value="rule">Ligne structurante</option><option value="band">Bande colorée</option><option value="editorial">Éditorial</option><option value="minimal">Minimal</option>
            </select>
          </label>
          <label className={styles.field}>Densité
            <select value={template.layout.density} onChange={(event) => updateNested("layout", { ...template.layout, density: event.target.value as DocumentTemplate["layout"]["density"] })} disabled={!canManage}>
              <option value="compact">Compacte</option><option value="balanced">Équilibrée</option><option value="spacious">Aérée</option>
            </select>
          </label>
          <label className={styles.field}>Style des tableaux
            <select value={template.layout.tableStyle} onChange={(event) => updateNested("layout", { ...template.layout, tableStyle: event.target.value as DocumentTemplate["layout"]["tableStyle"] })} disabled={!canManage}>
              <option value="classic">Classique</option><option value="striped">Alterné</option><option value="minimal">Minimal</option><option value="boxed">Encadré</option>
            </select>
          </label>
          <label className={styles.field}>Alignement des totaux
            <select value={template.layout.totalsAlignment} onChange={(event) => updateNested("layout", { ...template.layout, totalsAlignment: event.target.value as DocumentTemplate["layout"]["totalsAlignment"] })} disabled={!canManage}>
              <option value="right">À droite</option><option value="left">À gauche</option><option value="full">Pleine largeur</option>
            </select>
          </label>
          <label className={styles.field}>Position du cachet
            <select value={template.layout.stampPosition} onChange={(event) => updateNested("layout", { ...template.layout, stampPosition: event.target.value as DocumentTemplate["layout"]["stampPosition"] })} disabled={!canManage}>
              <option value="top-right">Haut droite</option><option value="bottom-right">Bas droite</option><option value="bottom-left">Bas gauche</option>
            </select>
          </label>
          <label className={styles.field}>Disposition des signatures
            <select value={template.layout.signatureLayout} onChange={(event) => updateNested("layout", { ...template.layout, signatureLayout: event.target.value as DocumentTemplate["layout"]["signatureLayout"] })} disabled={!canManage}>
              <option value="side-by-side">Côte à côte</option><option value="stacked">Verticale</option>
            </select>
          </label>
        </div>
        <div className={styles.colorGrid}>
          {(["primary", "accent", "text", "muted", "surface", "border"] as const).map((key) => <label key={key}> {({ primary: "Couleur principale", accent: "Accent", text: "Texte", muted: "Texte secondaire", surface: "Fond", border: "Bordures" })[key]} <input type="color" value={template.palette[key]} onChange={(event) => updateNested("palette", { ...template.palette, [key]: event.target.value })} disabled={!canManage}/></label>)}
        </div>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Police des titres
            <select value={template.typography.headingFont} onChange={(event) => updateNested("typography", { ...template.typography, headingFont: event.target.value as DocumentTemplate["typography"]["headingFont"] })} disabled={!canManage}>
              {["Manrope", "DM Sans", "Georgia", "Arial", "Times New Roman"].map((font) => <option key={font}>{font}</option>)}
            </select>
          </label>
          <label className={styles.field}>Police du corps
            <select value={template.typography.bodyFont} onChange={(event) => updateNested("typography", { ...template.typography, bodyFont: event.target.value as DocumentTemplate["typography"]["bodyFont"] })} disabled={!canManage}>
              {["DM Sans", "Manrope", "Georgia", "Arial", "Times New Roman"].map((font) => <option key={font}>{font}</option>)}
            </select>
          </label>
        </div>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Taille des titres · {template.typography.headingSize}px
            <input type="range" min="16" max="44" value={template.typography.headingSize} onChange={(event) => updateNested("typography", { ...template.typography, headingSize: Number(event.target.value) })} disabled={!canManage}/>
          </label>
          <label className={styles.field}>Taille du texte · {template.typography.bodySize}px
            <input type="range" min="8" max="16" value={template.typography.bodySize} onChange={(event) => updateNested("typography", { ...template.typography, bodySize: Number(event.target.value) })} disabled={!canManage}/>
          </label>
          <label className={styles.field}>Interligne · {template.typography.lineHeight.toFixed(2)}
            <input type="range" min="1.1" max="2" step="0.05" value={template.typography.lineHeight} onChange={(event) => updateNested("typography", { ...template.typography, lineHeight: Number(event.target.value) })} disabled={!canManage}/>
          </label>
        </div>
        <div className={styles.field}>
          <span>Éléments affichés</span>
          <div className={styles.visibilityGrid}>
            {Object.entries({ logo: "Logo", pageNumbers: "Pagination", footer: "Pied de page", taxBreakdown: "Détail des taxes", paymentInstructions: "Instructions de paiement", signature: "Zone de signature", stamp: "Zone de cachet", watermark: "Filigrane" }).map(([key, label]) => <label key={key}><input type="checkbox" checked={template.visibility[key as keyof DocumentTemplate["visibility"]]} onChange={(event) => updateNested("visibility", { ...template.visibility, [key]: event.target.checked })} disabled={!canManage}/>{label}</label>)}
          </div>
        </div>
        <label className={styles.field}>Libellé du titre (personnalisable)
          <input value={template.labels.documentTitle ?? ""} placeholder={meta.label} maxLength={80} onChange={(event) => update("labels", { ...template.labels, documentTitle: event.target.value })} disabled={!canManage}/>
        </label>
        <div className={styles.fieldGrid}>
          <label className={styles.field}>Libellé destinataire
            <input value={template.labels.recipientLabel ?? ""} placeholder="DESTINATAIRE" maxLength={80} onChange={(event) => update("labels", { ...template.labels, recipientLabel: event.target.value })} disabled={!canManage}/>
          </label>
          <label className={styles.field}>Texte du pied de page
            <input value={template.labels.footerText ?? ""} placeholder="Document généré par PACTORA" maxLength={80} onChange={(event) => update("labels", { ...template.labels, footerText: event.target.value })} disabled={!canManage}/>
          </label>
        </div>
        <label className={styles.defaultToggle}><input type="checkbox" checked={template.isDefault} onChange={(event) => update("isDefault", event.target.checked)} disabled={!canManage}/> Utiliser par défaut pour les nouveaux documents de ce type</label>
        <div className={styles.actions}>
          <button type="button" onClick={save} disabled={!canManage || pending}>{pending ? "Enregistrement…" : "Enregistrer le modèle"}</button>
          <button type="button" className={styles.secondaryButton} onClick={exportTemplate}>Exporter JSON</button>
          <label className={styles.importButton}>Importer JSON<input type="file" accept="application/json,.json" onChange={(event) => { void importTemplate(event); }} disabled={!canManage}/></label>
          {template.id && canManage ? <button type="button" className={styles.dangerButton} onClick={archive} disabled={pending}>Archiver</button> : null}
        </div>
        {message ? <p className={styles.message} role="status">{message}</p> : null}
        {!canManage ? <p className={styles.readOnly}>Consultation seule : les responsables de l’organisation peuvent créer, modifier et archiver les modèles.</p> : null}
      </section>

      <section className={styles.previewPanel}>
        <div className={styles.previewHeading}><div><p className="eyebrow">APERÇU EN DIRECT</p><h2>Le rendu prend forme.</h2></div><span>02 / 03</span></div>
        <div className={styles.paperStage}>
          <article className={`${styles.paper} ${template.page.size === "A5" && template.page.orientation === "landscape" ? styles.a5Landscape : template.page.size === "A5" ? styles.a5 : ""} ${template.page.size === "A3" && template.page.orientation === "landscape" ? styles.a3Landscape : template.page.size === "A3" ? styles.a3 : ""} ${template.page.size === "A4" && template.page.orientation === "landscape" ? styles.landscape : ""} ${thermal ? styles.thermal : ""}`} data-kind={template.documentType} data-style={template.styleId} data-header={template.layout.headerStyle} data-density={template.layout.density} data-table={template.layout.tableStyle} data-totals={template.layout.totalsAlignment} data-stamp={template.layout.stampPosition} data-signature={template.layout.signatureLayout} style={cssPalette(template)}>
            <header className={styles.paperHeader}>
              <div className={styles.paperBrand}>{template.visibility.logo ? <span className={styles.logoMark}>P</span> : null}<div><strong>VOTRE ORGANISATION</strong><small>Adresse · Téléphone · Identifiant fiscal</small></div></div>
              <div className={styles.paperTitle}><small>{template.labels.documentTitle || meta.label.toUpperCase()}</small><h3>{template.documentType === "quote" ? "Proposition commerciale" : template.documentType === "receipt" ? "Paiement reçu" : template.documentType === "contract" ? "Accord des parties" : meta.label}</h3><span>REF · PCT-000024</span></div>
            </header>
            {template.documentType === "receipt" ? <div className={styles.receiptBody}>
              <div className={styles.receiptStatus}>✓ PAIEMENT ENREGISTRÉ</div><p>Reçu de : <strong>Client Exemple</strong></p><p>Référence : <strong>FAC-000124</strong></p><p>Mode : <strong>Mobile Money</strong></p><div className={styles.receiptAmount}><small>MONTANT REÇU</small><strong>125 000 FCFA</strong></div><p>Solde restant : 0 FCFA</p><div className={styles.dashedLine}/><small>Merci pour votre confiance.</small>
            </div> : template.documentType === "contract" ? <div className={styles.contractBody}>
              <p>ENTRE LES SOUSSIGNÉS</p><h4>Organisation Exemple</h4><p>ET</p><h4>Partenaire Exemple</h4><div className={styles.contractClause}><strong>ARTICLE 1 — OBJET</strong><p>Les parties conviennent des prestations, obligations et conditions décrites dans le présent accord.</p></div><div className={styles.contractClause}><strong>ARTICLE 2 — DURÉE ET EXÉCUTION</strong><p>Les échéances, responsabilités et modalités d’exécution sont précisées ci-dessous.</p></div><div className={styles.signatureRow}><span>La première partie</span><span>La seconde partie</span></div>
            </div> : template.documentType === "quote" ? <div className={styles.quoteBody}>
              <div className={styles.quoteLead}><small>VOTRE PROJET, NOTRE PROPOSITION</small><h4>Une solution adaptée à votre besoin.</h4><p>Proposition valable jusqu’au 30/06/2027 · Réponse attendue avant échéance.</p></div><div className={styles.quoteScope}><strong>01 / PÉRIMÈTRE</strong><p>Définition de la prestation, livrables attendus et calendrier d’exécution.</p></div><div className={styles.quotePrice}><span>Budget proposé</span><strong>450 000 FCFA</strong></div><div className={styles.signatureRow}><span>Acceptation du client</span><span>Date et signature</span></div>
            </div> : template.documentType === "delivery_note" ? <div className={styles.logisticsBody}>
              <div className={styles.infoGrid}><span>Destinataire <strong>Client Exemple</strong></span><span>Date d’expédition <strong>16/12/2026</strong></span><span>Référence commande <strong>CMD-00031</strong></span><span>Transporteur <strong>À préciser</strong></span></div><table><thead><tr><th>Désignation</th><th>Commandé</th><th>Livré</th><th>Réserve</th></tr></thead><tbody><tr><td>Produit A</td><td>10</td><td>10</td><td>—</td></tr><tr><td>Produit B</td><td>8</td><td>7</td><td>1 manquant</td></tr></tbody></table><div className={styles.signatureRow}><span>Remis par le transporteur</span><span>Réception client</span></div>
            </div> : template.documentType === "goods_receipt" ? <div className={styles.goodsReceiptBody}>
              <div className={styles.infoGrid}><span>Fournisseur <strong>Fournisseur Exemple</strong></span><span>Réception <strong>16/12/2026</strong></span><span>Bon de commande <strong>BC-00038</strong></span><span>Entrepôt <strong>Magasin principal</strong></span></div><div className={styles.qualityBanner}>CONTRÔLE DE RÉCEPTION · QUALITÉ ET QUANTITÉS</div><table><thead><tr><th>Article</th><th>Attendu</th><th>Conforme</th><th>État</th></tr></thead><tbody><tr><td>Matériel A</td><td>5</td><td>5</td><td>Conforme</td></tr><tr><td>Matériel B</td><td>8</td><td>7</td><td>Écart constaté</td></tr></tbody></table><div className={styles.discrepancyBox}>Écarts / réserves : une unité manquante à documenter.</div><div className={styles.signatureRow}><span>Magasinier</span><span>Contrôle qualité</span></div>
            </div> : template.documentType === "credit_note" ? <div className={styles.creditBody}>
              <div className={styles.creditAlert}>AVOIR · CORRECTION COMMERCIALE</div><p>Facture d’origine : <strong>FAC-000118</strong></p><p>Motif : correction de quantité / retour.</p><table><thead><tr><th>Élément crédité</th><th>Montant</th></tr></thead><tbody><tr><td>Prestation annulée</td><td>− 25 000</td></tr></tbody></table><div className={styles.creditTotal}>TOTAL À CRÉDITER <strong>25 000 FCFA</strong></div>
            </div> : template.documentType === "purchase_order" ? <div className={styles.orderBody}>
              <div className={styles.infoGrid}><span>Fournisseur <strong>Fournisseur Exemple</strong></span><span>Commande <strong>BC-00038</strong></span><span>Livraison attendue <strong>30/06/2027</strong></span><span>Lieu <strong>Magasin principal</strong></span></div><table><thead><tr><th>Article commandé</th><th>Qté</th><th>Prix</th><th>Total</th></tr></thead><tbody><tr><td>Matériel A</td><td>5</td><td>20 000</td><td>100 000</td></tr><tr><td>Matériel B</td><td>2</td><td>35 000</td><td>70 000</td></tr></tbody></table><div className={styles.orderApproval}>Visa / approbation interne</div>
            </div> : template.documentType === "certificate" ? <div className={styles.certificateBody}>
              <small>DOCUMENT DE RECONNAISSANCE</small><h4>ATTESTATION</h4><p>Il est certifié que</p><strong>Nom du bénéficiaire</strong><p>a satisfait aux conditions précisées dans le présent document.</p><div className={styles.certificateSeal}>CERTIFIÉ<br/>PACTORA</div><div className={styles.signatureRow}><span>Autorité émettrice</span><span>Cachet officiel</span></div>
            </div> : template.documentType === "account_statement" ? <div className={styles.statementBody}>
              <div className={styles.statementPeriod}><span>RELEVÉ DE COMPTE</span><strong>01 — 30 JUIN 2027</strong></div><div className={styles.statementBalances}><span>Solde initial <strong>450 000</strong></span><span>Total débits <strong>− 125 000</strong></span><span>Total crédits <strong>+ 300 000</strong></span><span>Solde final <strong>625 000 FCFA</strong></span></div><table><thead><tr><th>Date</th><th>Libellé du mouvement</th><th>Débit</th><th>Crédit</th><th>Solde</th></tr></thead><tbody><tr><td>03/06</td><td>Règlement client</td><td>—</td><td>300 000</td><td>750 000</td></tr><tr><td>12/06</td><td>Fournitures</td><td>125 000</td><td>—</td><td>625 000</td></tr></tbody></table><p className={styles.statementFoot}>Les mouvements sont présentés dans l’ordre chronologique.</p>
            </div> : template.documentType === "payment_reminder" ? <div className={styles.reminderBody}>
              <div className={styles.reminderBadge}>RAPPEL · ÉCHÉANCE DÉPASSÉE</div><p>À l’attention de <strong>Client Exemple</strong></p><h4>Régularisation de votre compte</h4><p>Nous vous informons qu’une échéance reste en attente de règlement. Merci de vérifier les éléments ci-dessous et de nous contacter en cas de difficulté.</p><table><thead><tr><th>Facture</th><th>Échéance</th><th>Montant dû</th></tr></thead><tbody><tr><td>FAC-000124</td><td>15/06/2027</td><td>125 000 FCFA</td></tr></tbody></table><div className={styles.reminderTotal}>TOTAL À RÉGLER <strong>125 000 FCFA</strong></div><div className={styles.reminderCall}>Règlement par Mobile Money, virement ou en agence.</div><p>Merci de votre collaboration.</p>
            </div> : template.documentType === "expense_voucher" ? <div className={styles.expenseBody}>
              <div className={styles.expenseTop}><span>JUSTIFICATIF DE DÉPENSE</span><strong>DV-2027-0042</strong></div><div className={styles.infoGrid}><span>Bénéficiaire <strong>Nom du bénéficiaire</strong></span><span>Service <strong>Administration</strong></span><span>Date <strong>16/06/2027</strong></span><span>Centre de coût <strong>Opérations</strong></span></div><h4>Motif et détail des dépenses</h4><p>Déplacement professionnel et fournitures liées à l’activité.</p><table><thead><tr><th>Nature</th><th>Justificatif</th><th>Montant</th></tr></thead><tbody><tr><td>Transport</td><td>Ticket / reçu</td><td>25 000</td></tr><tr><td>Fournitures</td><td>Facture fournisseur</td><td>18 500</td></tr></tbody></table><div className={styles.expenseTotal}>MONTANT À REMBOURSER <strong>43 500 FCFA</strong></div><div className={styles.signatureRow}><span>Bénéficiaire</span><span>Approbateur</span></div>
            </div> : template.documentType === "service_report" ? <div className={styles.serviceBody}>
              <div className={styles.serviceHeader}><span>RAPPORT D’INTERVENTION</span><strong>INT-2027-018</strong></div><div className={styles.infoGrid}><span>Client <strong>Client Exemple</strong></span><span>Site <strong>Ouagadougou</strong></span><span>Intervenant <strong>Technicien A</strong></span><span>Date / durée <strong>16 juin · 3 h</strong></span></div><h4>Travaux effectués</h4><ol><li>Diagnostic et contrôle initial.</li><li>Intervention corrective et remplacement.</li><li>Tests de fonctionnement et remise en service.</li></ol><h4>Observations et recommandations</h4><p>Fonctionnement vérifié. Prévoir un contrôle préventif à la prochaine échéance.</p><div className={styles.serviceChecklist}><span>✓ Contrôle réalisé</span><span>✓ Site remis en état</span><span>✓ Client informé</span></div><div className={styles.signatureRow}><span>Technicien</span><span>Validation client</span></div>
            </div> : template.documentType === "letter" ? <div className={styles.letterBody}>
              <div className={styles.letterDate}>Ouagadougou, le 16 décembre 2026</div><p>À l’attention de <strong>Madame / Monsieur le destinataire</strong></p><p>Objet : <strong>Objet de la correspondance</strong></p><p>Madame, Monsieur,</p><p>Nous vous adressons ce courrier afin de présenter notre demande, notre réponse ou les informations utiles au traitement de votre dossier.</p><p>Nous restons disponibles pour toute précision complémentaire et vous remercions de l’attention portée à cette correspondance.</p><p>Veuillez recevoir nos salutations distinguées.</p><div className={styles.letterSignoff}>Nom, fonction et signature</div>
            </div> : template.documentType === "report" ? <div className={styles.reportBody}>
              <div className={styles.reportCover}><small>RAPPORT DE PERFORMANCE · 2027</small><h4>Vue d’ensemble de l’activité.</h4><p>Synthèse exécutive · Période observée</p></div><div className={styles.reportKpis}><div><small>VOLUME</small><strong>248</strong><span>Documents</span></div><div><small>ENCAISSEMENTS</small><strong>8,4 M</strong><span>FCFA</span></div><div><small>CONVERSION</small><strong>64 %</strong><span>Devis acceptés</span></div></div><h4>Évolution de l’activité</h4><div className={styles.reportBars}><i style={{height:"35%"}}/><i style={{height:"55%"}}/><i style={{height:"46%"}}/><i style={{height:"72%"}}/><i style={{height:"61%"}}/><i style={{height:"88%"}}/></div><div className={styles.reportInsight}><strong>Lecture et recommandations</strong><p>Identifier les périodes de progression, les retards de conversion et les actions à prioriser.</p></div>
            </div> : <div className={styles.commercialBody}>
              {template.documentType === "proforma" ? <div className={styles.proformaBanner}>PRO FORMA · ESTIMATION NON DÉFINITIVE · NE CONSTITUE PAS UNE FACTURE FINALE</div> : null}
              <div className={styles.infoGrid}><span>Destinataire <strong>Client Exemple</strong></span><span>Date <strong>16/12/2026</strong></span><span>Référence <strong>REF-00024</strong></span><span>Échéance <strong>30/12/2026</strong></span></div>
              <table><thead><tr><th>Désignation</th><th>Qté</th><th>Prix unitaire</th><th>Total</th></tr></thead><tbody><tr><td>Prestation de service</td><td>2</td><td>50 000</td><td>100 000</td></tr><tr><td>Fourniture</td><td>1</td><td>25 000</td><td>25 000</td></tr></tbody></table>
              <div className={styles.totals}><span>Sous-total <strong>125 000 FCFA</strong></span>{template.visibility.taxBreakdown ? <span>Taxes <strong>0 FCFA</strong></span> : null}<span className={styles.grandTotal}>Total <strong>125 000 FCFA</strong></span></div>
              {template.visibility.paymentInstructions ? <div className={styles.paymentBox}>MODALITÉS DE PAIEMENT · Mobile Money / Banque / Espèces</div> : null}
              {template.visibility.signature ? <div className={styles.signatureRow}><span>Signature émetteur</span><span>Signature client</span></div> : null}
            </div>}
            {enabledBlocks.length ? <div className={styles.customBlocks}><small>ÉLÉMENTS PERSONNALISÉS</small>{enabledBlocks.map((block) => <DocumentDesignBlockView key={block.id} block={block}/>)}</div> : null}
            {template.visibility.stamp ? <div className={styles.stampPreview}>CACHET / VISA</div> : null}
            {template.visibility.footer ? <footer className={styles.paperFooter}><span>{template.labels.footerText || "Document de démonstration · Données fictives"}</span>{template.visibility.pageNumbers ? <span>Page 1 / 1</span> : null}</footer> : null}
            {template.visibility.watermark ? <span className={styles.watermark}>APERÇU</span> : null}
          </article>
        </div>
        <p className={styles.previewNote}>Aperçu structurel avec données fictives. Les données réelles, numéros et preuves sont chargés au moment de générer un document.</p>
      </section>
    </div>

    <section className={styles.blocksPanel}>
      <div className={styles.sectionHeading}><div><p className="eyebrow">COMPOSITION LIBRE</p><h2>Ajoutez vos propres blocs.</h2></div><span>03 / 03</span></div>
      <p className={styles.blocksIntro}>Réorganisez, activez ou personnalisez les sections. Le contenu est enregistré comme texte structuré : aucun HTML ou script libre n’est exécuté.</p>
      <div className={styles.addBlockRow}>
        <button type="button" onClick={() => addBlock("heading")} disabled={!canManage}>＋ Titre</button>
        <button type="button" onClick={() => addBlock("text")} disabled={!canManage}>＋ Texte</button>
         <button type="button" onClick={() => addBlock("table")} disabled={!canManage}>＋ Tableau</button>
        <button type="button" onClick={() => addBlock("signature")} disabled={!canManage}>＋ Signature</button>
        <button type="button" onClick={() => addBlock("stamp")} disabled={!canManage}>＋ Cachet</button>
         <button type="button" onClick={() => addBlock("terms")} disabled={!canManage}>＋ Conditions</button>
        <button type="button" onClick={() => addBlock("divider")} disabled={!canManage}>＋ Séparateur</button>
        <button type="button" onClick={() => addBlock("timeline")} disabled={!canManage}>＋ Chronologie</button>
        <button type="button" onClick={() => addBlock("chart")} disabled={!canManage}>＋ Mini-graphique</button>
        <button type="button" onClick={() => addBlock("image")} disabled={!canManage}>＋ Image</button>
        <button type="button" onClick={() => addBlock("qr")} disabled={!canManage}>＋ QR</button>
        <button type="button" onClick={() => addBlock("barcode")} disabled={!canManage}>＋ Code-barres</button>
      </div>
      <div className={styles.blockList}>
        {template.blocks.map((block, index) => <article className={styles.blockCard} key={block.id}>
          <div className={styles.blockTools}>
            <label><input type="checkbox" checked={block.enabled} onChange={(event) => updateBlock(index, { enabled: event.target.checked })} disabled={!canManage}/> {block.enabled ? "Visible" : "Masqué"}</label>
            <span>{block.kind.toUpperCase()}</span>
            <button type="button" onClick={() => moveBlock(index, -1)} disabled={!canManage || index === 0} aria-label="Monter le bloc">↑</button>
            <button type="button" onClick={() => moveBlock(index, 1)} disabled={!canManage || index === template.blocks.length - 1} aria-label="Descendre le bloc">↓</button>
            <button type="button" onClick={() => update("blocks", template.blocks.filter((_, i) => i !== index).map((item, order) => ({ ...item, order })))} disabled={!canManage} aria-label="Supprimer le bloc">×</button>
          </div>
          <input value={block.title} maxLength={100} onChange={(event) => updateBlock(index, { title: event.target.value })} disabled={!canManage} aria-label="Titre du bloc"/>
          <textarea value={block.content} maxLength={5000} onChange={(event) => updateBlock(index, { content: event.target.value })} disabled={!canManage} rows={2} aria-label="Contenu du bloc" placeholder={block.kind === "chart" ? '{"labels":["Janvier","Février","Mars"],"values":[12,18,15]}' : block.kind === "timeline" ? "Date | Étape | Détail" : block.kind === "image" ? "Légende de l’image à associer" : block.kind === "qr" ? "URL ou référence à encoder" : block.kind === "barcode" ? "Référence à encoder" : "Ajoutez vos instructions, clauses, notes ou texte personnalisé…"}/>
        </article>)}
      </div>
    </section>
  </div>;
}
