"use client";

import { useEffect, useRef, useState } from "react";
import type { Template } from "@pdfme/common";
import { validateCustomPdfTemplate } from "@/lib/pdf-template-validation";
import styles from "./pdf-template-studio.module.css";

type DesignerInstance = { getTemplate(): Template; destroy(): void };
type Category = "invoice" | "receipt" | "quote" | "purchase_order" | "deposit_slip" | "voucher" | "coupon" | "administrative" | "delivery_note";

const categories: Array<{ id: Category; label: string }> = [
  { id: "invoice", label: "Factures" },
  { id: "quote", label: "Devis" },
  { id: "receipt", label: "Reçus et quittances" },
  { id: "purchase_order", label: "Bons de commande" },
  { id: "delivery_note", label: "Bons de livraison" },
  { id: "deposit_slip", label: "Bordereaux et dépôts" },
  { id: "voucher", label: "Bons et justificatifs" },
  { id: "coupon", label: "Coupons et bons cadeaux" },
  { id: "administrative", label: "Documents administratifs" },
];

type StarterPreset = "professional" | "minimal" | "ledger" | "editorial";

const starterPresets: Array<{ id: StarterPreset; label: string }> = [
  { id: "professional", label: "Professionnel" },
  { id: "minimal", label: "Minimal" },
  { id: "ledger", label: "Registre" },
  { id: "editorial", label: "Éditorial" },
];

function textField(name: string, x: number, y: number, width: number, height: number, fontSize: number, content: string) {
  return { name, type: "text", position: { x, y }, width, height, fontSize, content };
}

function createStarterTemplate(preset: StarterPreset = "professional"): Template {
  const professional = [
    textField("organization_name", 14, 15, 110, 12, 18, "Nom de votre organisation"),
    textField("document_label", 14, 34, 90, 8, 11, "FACTURE"),
    textField("document_number", 14, 45, 90, 8, 10, "N° FAC-0001"),
    textField("issue_date", 14, 58, 70, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 14, 82, 90, 8, 11, "Nom du client"),
    textField("document_lines", 14, 105, 180, 48, 9, "Désignation — Quantité — Prix\nPrestation — 1 — 0"),
    textField("total", 125, 170, 70, 12, 16, "TOTAL : 0 XOF"),
    textField("notes", 14, 205, 180, 18, 9, "Conditions et informations complémentaires"),
  ];
  const minimal = [
    textField("organization_name", 18, 18, 105, 14, 20, "Nom de votre organisation"),
    textField("document_label", 18, 48, 110, 12, 16, "FACTURE"),
    textField("document_number", 18, 63, 80, 7, 9, "N° FAC-0001"),
    textField("issue_date", 135, 63, 58, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 18, 88, 100, 9, 12, "Nom du client"),
    textField("document_lines", 18, 120, 175, 48, 9, "Désignation — Quantité — Prix\nPrestation — 1 — 0"),
    textField("total", 115, 185, 78, 14, 17, "TOTAL : 0 XOF"),
    textField("notes", 18, 220, 175, 18, 8, "Conditions et informations complémentaires"),
  ];
  const ledger = [
    textField("organization_name", 12, 12, 110, 10, 15, "Nom de votre organisation"),
    textField("document_label", 12, 28, 90, 7, 10, "FACTURE / REGISTRE"),
    textField("document_number", 140, 12, 55, 7, 9, "N° FAC-0001"),
    textField("issue_date", 140, 22, 55, 6, 8, "Date : 26/12/2026"),
    textField("contact_name", 12, 48, 90, 7, 9, "Client / Fournisseur"),
    textField("document_lines", 12, 70, 186, 105, 8, "Désignation · Qté · Prix · Taxe · Total\nPrestation · 1 · 0 · 0 · 0"),
    textField("subtotal", 130, 185, 65, 6, 8, "Sous-total : 0 XOF"),
    textField("tax", 130, 193, 65, 6, 8, "Taxes : 0 XOF"),
    textField("total", 120, 204, 75, 10, 13, "TOTAL : 0 XOF"),
    textField("notes", 12, 230, 185, 15, 8, "Référence, mode de règlement et observations"),
  ];
  const editorial = [
    textField("organization_name", 14, 14, 110, 12, 17, "Nom de votre organisation"),
    textField("organization_address", 14, 29, 90, 6, 8, "Adresse · Ville · Pays"),
    textField("document_label", 14, 55, 150, 20, 27, "FACTURE"),
    textField("document_number", 14, 81, 80, 7, 9, "N° FAC-0001"),
    textField("issue_date", 130, 81, 65, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 14, 105, 90, 8, 11, "Nom du client"),
    textField("document_lines", 14, 135, 182, 48, 9, "Désignation — Quantité — Prix\nPrestation — 1 — 0"),
    textField("total", 118, 200, 78, 14, 18, "TOTAL : 0 XOF"),
    textField("notes", 14, 232, 182, 16, 8, "Conditions et informations complémentaires"),
  ];
  const schemas = preset === "minimal" ? minimal : preset === "ledger" ? ledger : preset === "editorial" ? editorial : professional;
  return {
    basePdf: {
      width: 210,
      height: 297,
      padding: [12, 12, 12, 12],
      staticSchema: [
        {
          name: "pactora_footer_label",
          type: "text",
          content: "Document émis avec PACTORA",
          position: { x: 12, y: 282 },
          width: 125,
          height: 8,
          fontSize: 7,
          fontColor: "#737373",
          readOnly: true,
        },
        {
          name: "pactora_page_number",
          type: "text",
          content: "Page {currentPage} sur {totalPages}",
          position: { x: 150, y: 282 },
          width: 48,
          height: 8,
          fontSize: 7,
          fontColor: "#737373",
          alignment: "right",
          readOnly: true,
        },
      ],
    },
    schemas: [schemas],
  };
}

export function PdfTemplateStudio({ organizationId, canManageTemplates }: { organizationId: string; canManageTemplates: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const designerRef = useRef<DesignerInstance | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<Category>("invoice");
  const [presetId, setPresetId] = useState<StarterPreset>("professional");
  const [templateName, setTemplateName] = useState("Mon modèle personnalisé");
  const [activeTemplate, setActiveTemplate] = useState<Template>(createStarterTemplate);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("Préparation de l’éditeur PDF…");

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/organizations/${organizationId}/document-templates`, { cache: "no-store" })
      .then((response) => response.ok ? response.json() : Promise.reject(new Error("Impossible de charger les modèles.")))
      .then((payload) => {
        if (!active) return;
        const saved = payload.templates?.find((item: { category: string; custom_template?: unknown; template_name?: string | null }) => item.category === category && item.custom_template);
        if (saved) {
          setActiveTemplate(saved.custom_template as Template);
          setTemplateName(saved.template_name || "Mon modèle personnalisé");
          setNotice("Votre modèle personnalisé est chargé. Les modifications ne sont pas enregistrées automatiquement.");
        } else {
          setActiveTemplate(createStarterTemplate());
          setTemplateName(`Modèle ${categories.find((item) => item.id === category)?.label.toLowerCase() ?? "personnalisé"}`);
          setNotice("Modèle vierge prêt. Déplacez les champs, ajoutez des textes, images, signatures, QR codes et tableaux.");
        }
      })
      .catch((error) => { if (active) setNotice(error instanceof Error ? error.message : "Chargement impossible."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [organizationId, category]);

  useEffect(() => {
    if (!containerRef.current || loading) return;
    let cancelled = false;
    let instance: DesignerInstance | null = null;
    void Promise.all([import("@pdfme/ui"), import("@pdfme/schemas")]).then(([ui, schemas]) => {
      if (cancelled || !containerRef.current) return;
      const plugins = { text: schemas.text, image: schemas.image, signature: schemas.signature, qrcode: schemas.barcodes.qrcode, table: schemas.table };
      instance = new ui.Designer({
        domContainer: containerRef.current,
        template: activeTemplate,
        plugins,
        options: { zoomLevel: 0.85, sidebarOpen: true, lang: "fr", theme: { token: { colorPrimary: "#C9343A", colorPrimaryBg: "#FCEBED", colorWhite: "#FFFFFF" } } },
      }) as DesignerInstance;
      designerRef.current = instance;
      setNotice("Éditeur prêt : textes, images, signatures, QR codes et tableaux sont disponibles.");
    }).catch(() => setNotice("Le moteur de conception PDF n’a pas pu démarrer. Rechargez la page."));
    return () => {
      cancelled = true;
      instance?.destroy();
      if (designerRef.current === instance) designerRef.current = null;
      if (containerRef.current) containerRef.current.replaceChildren();
    };
  }, [activeTemplate, loading]);

  async function saveTemplate() {
    const template = designerRef.current?.getTemplate();
    if (!template) { setNotice("L’éditeur n’est pas encore prêt."); return; }
    setSaving(true);
    setNotice("");
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-templates`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, templateName, customTemplate: template }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Enregistrement impossible.");
      setActiveTemplate(payload.template.custom_template as Template);
      setNotice("Modèle enregistré et partagé avec les membres de votre organisation.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  }

  async function exportPdf() {
    const template = designerRef.current?.getTemplate();
    if (!template) return;
    try {
      const [{ generate }, schemas] = await Promise.all([import("@pdfme/generator"), import("@pdfme/schemas")]);
      const plugins = { text: schemas.text, image: schemas.image, signature: schemas.signature, qrcode: schemas.barcodes.qrcode, table: schemas.table };
      const values: Record<string, string> = {};
      for (const page of template.schemas) {
        for (const field of page) {
          const name = String(field.name);
          values[name] = typeof field.content === "string" ? field.content : "";
        }
      }
      const bytes = await generate({ template, inputs: [values], plugins });
      const blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${templateName.trim().replace(/[^a-z0-9-_]+/gi, "-") || "modele-pactora"}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
      setNotice("Aperçu PDF exporté. Les champs affichent leurs valeurs d’exemple.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "La génération PDF a échoué.");
    }
  }

  async function importJson(file: File | undefined) {
    if (!file) return;
    if (file.size > 256 * 1024) {
      setNotice("Ce fichier dépasse la limite de 256 Ko.");
      return;
    }
    try {
      const parsed: unknown = JSON.parse(await file.text());
      const result = validateCustomPdfTemplate(parsed);
      if (!result.valid) throw new Error(result.message);
      setActiveTemplate(result.template as unknown as Template);
      const inferredName = file.name.replace(/\\.json$/i, "").replace(/[-_]+/g, " ").trim();
      if (inferredName.length >= 3 && inferredName.length <= 100) setTemplateName(inferredName);
      setNotice("Modèle JSON importé dans l’éditeur. Vérifiez le rendu puis enregistrez-le pour le partager.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Le fichier JSON n’est pas un modèle PDF valide.");
    } finally {
      if (importInputRef.current) importInputRef.current.value = "";
    }
  }

  function exportJson() {
    const template = designerRef.current?.getTemplate();
    if (!template) return;
    const blob = new Blob([JSON.stringify(template, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "modele-pactora.json";
    anchor.click();
    URL.revokeObjectURL(url);
    setNotice("Copie JSON du modèle exportée.");
  }

  return (
    <section className={styles.studio}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>PACTORA · STUDIO PDF VISUEL</p>
          <h2>Créez votre propre modèle documentaire</h2>
          <p>Placez les champs librement sur une page A4, ajustez les dimensions et enregistrez votre modèle. Les structures de départ ajoutent automatiquement un pied de page et une pagination sur chaque page générée.</p>
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => void exportPdf()} disabled={loading}>Exporter un aperçu PDF</button>
          <button type="button" onClick={() => importInputRef.current?.click()} disabled={loading}>Importer JSON</button>
          <button type="button" onClick={exportJson} disabled={loading}>Exporter JSON</button>
          <input ref={importInputRef} type="file" accept="application/json,.json" hidden onChange={(event) => void importJson(event.target.files?.[0])} />
          <button type="button" className={styles.primary} onClick={() => void saveTemplate()} disabled={loading || saving || !canManageTemplates}>{saving ? "Enregistrement…" : "Enregistrer le modèle"}</button>
        </div>
      </header>

      <div className={styles.settings}>
        <label>Catégorie du modèle
          <select value={category} onChange={(event) => setCategory(event.target.value as Category)}>
            {categories.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>Structure de départ
          <select value={presetId} onChange={(event) => setPresetId(event.target.value as StarterPreset)}>
            {starterPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => {
          setActiveTemplate(createStarterTemplate(presetId));
          setNotice("Structure de départ chargée. Les modifications précédentes non enregistrées sont remplacées.");
        }} disabled={loading}>Charger cette structure</button>
        <label>Nom du modèle
          <input value={templateName} onChange={(event) => setTemplateName(event.target.value)} maxLength={100} minLength={3} />
        </label>
        <div className={styles.help}>
          <strong>Champs dynamiques disponibles</strong>
          <span>organization_name / company_name · document_label · document_number / invoice_number · issue_date / date · due_date · contact_name / client_name / customer_name / supplier_name · contact_email · contact_phone · contact_address · subtotal / subtotal_amount · tax / tax_amount / vat_amount · total / grand_total · currency / currency_code · document_lines / items / line_items · line_count · notes · source_label · status</span>
        </div>
      </div>

      <div className={styles.editorFrame}>
        {loading ? <div className={styles.loading}>Chargement de votre modèle…</div> : null}
        <div ref={containerRef} className={styles.editor} aria-label="Éditeur visuel de modèle PDF" />
      </div>
      <p className={styles.notice} role="status" aria-live="polite">{notice}</p>
      <p className={styles.footnote}>{canManageTemplates ? "Les modèles sont enregistrés au niveau de l’organisation et partagés avec ses membres." : "Vous pouvez concevoir et exporter des modèles. La publication partagée est réservée aux propriétaires, administrateurs et gestionnaires."} L’export PDF ci-dessus utilise des valeurs d’exemple, pas les données d’un client réel.</p>
    </section>
  );
}
