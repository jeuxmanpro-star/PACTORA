"use client";

import { useEffect, useRef, useState } from "react";
import type { Template } from "@pdfme/common";
import { validateCustomPdfTemplate } from "@/lib/pdf-template-validation";
import { findFreeDocumentBlockPosition } from "@/lib/document-template-layout";
import { formatMinorAmount } from "@/lib/money";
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
type AssetCategory = "logo" | "signature" | "stamp" | "background" | "other";
type DocumentAsset = {
  id: string; name: string; category: AssetCategory; mimeType: string;
  sizeBytes: number; createdAt: string; url: string | null;
};
type PreviewDocument = {
  id: string;
  document_number: string;
  document_type: string;
  status: string;
  issue_date: string;
  total_minor: string;
  currency: string;
};
type GeneratedPdf = {
  id: string;
  document_number: string;
  template_category: Category;
  template_id: string;
  template_updated_at: string | null;
  filename: string;
  size_bytes: number;
  sha256: string;
  created_at: string;
  generated_by: string | null;
};
type TemplateVersion = {
  id: string;
  category: Category;
  version: number;
  template_id: string;
  template_name: string | null;
  custom_template: Template | null;
  changed_by: string | null;
  created_at: string;
};

const starterPresets: Array<{ id: StarterPreset; label: string }> = [
  { id: "professional", label: "Professionnel" },
  { id: "minimal", label: "Minimal" },
  { id: "ledger", label: "Registre" },
  { id: "editorial", label: "Éditorial" },
];

function textField(name: string, x: number, y: number, width: number, height: number, fontSize: number, content: string) {
  return { name, type: "text", position: { x, y }, width, height, fontSize, content };
}

function imageField(name: string, x: number, y: number, width: number, height: number) {
  return {
    name, type: "image", content: "",
    position: { x, y }, width, height,
    rotate: 0, opacity: 1, objectFit: "contain",
    objectPosition: "center center", required: false, readOnly: false,
  };
}

function tableField(name: string, x: number, y: number, width: number, height: number) {
  return {
    name,
    type: "table",
    position: { x, y },
    width,
    height,
    content: JSON.stringify([["Prestation", "1", "0 XOF", "0 %", "0 XOF"]]),
    showHead: true,
    head: ["Désignation", "Qté", "Prix unitaire", "Taxe", "Total"],
    headWidthPercentages: [38, 10, 18, 12, 22],
    tableStyles: { borderWidth: 0.25, borderColor: "#D9D9D9" },
    headStyles: {
      fontName: "Roboto", fontSize: 8, characterSpacing: 0,
      alignment: "left", verticalAlignment: "middle", lineHeight: 1,
      fontColor: "#FFFFFF", borderColor: "#572BF2", backgroundColor: "#572BF2",
      borderWidth: { top: 0.2, right: 0.2, bottom: 0.2, left: 0.2 },
      padding: { top: 3, right: 3, bottom: 3, left: 3 },
    },
    bodyStyles: {
      fontName: "Roboto", fontSize: 7, characterSpacing: 0,
      alignment: "left", verticalAlignment: "middle", lineHeight: 1,
      fontColor: "#262626", borderColor: "#D9D9D9", backgroundColor: "",
      alternateBackgroundColor: "#F6F6F6",
      borderWidth: { top: 0.1, right: 0.1, bottom: 0.1, left: 0.1 },
      padding: { top: 3, right: 3, bottom: 3, left: 3 },
    },
    columnStyles: {},
    required: false,
    readOnly: false,
  };
}

function createStarterTemplate(preset: StarterPreset = "professional"): Template {
  const professional = [
    imageField("organization_logo", 14, 14, 26, 22),
    textField("organization_name", 46, 15, 78, 12, 18, "Nom de votre organisation"),
    textField("document_label", 14, 38, 90, 8, 11, "FACTURE"),
    textField("document_number", 14, 49, 90, 8, 10, "N° FAC-0001"),
    textField("issue_date", 14, 60, 70, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 14, 82, 90, 8, 11, "Nom du client"),
    tableField("document_lines", 14, 105, 180, 48),
    textField("total", 125, 170, 70, 12, 16, "TOTAL : 0 XOF"),
    textField("notes", 14, 205, 145, 18, 9, "Conditions et informations complémentaires"),
    imageField("organization_stamp", 164, 238, 30, 30),
  ];
  const minimal = [
    imageField("organization_logo", 18, 18, 26, 22),
    textField("organization_name", 50, 18, 73, 14, 20, "Nom de votre organisation"),
    textField("document_label", 18, 48, 110, 12, 16, "FACTURE"),
    textField("document_number", 18, 63, 80, 7, 9, "N° FAC-0001"),
    textField("issue_date", 135, 63, 58, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 18, 88, 100, 9, 12, "Nom du client"),
    tableField("document_lines", 18, 120, 175, 48),
    textField("total", 115, 185, 78, 14, 17, "TOTAL : 0 XOF"),
    textField("notes", 18, 220, 135, 18, 8, "Conditions et informations complémentaires"),
    imageField("organization_stamp", 160, 246, 32, 28),
  ];
  const ledger = [
    imageField("organization_logo", 12, 12, 22, 20),
    textField("organization_name", 40, 12, 82, 10, 15, "Nom de votre organisation"),
    textField("document_label", 12, 36, 90, 7, 10, "FACTURE / REGISTRE"),
    textField("document_number", 140, 12, 55, 7, 9, "N° FAC-0001"),
    textField("issue_date", 140, 22, 55, 6, 8, "Date : 26/12/2026"),
    textField("contact_name", 12, 48, 90, 7, 9, "Client / Fournisseur"),
    tableField("document_lines", 12, 70, 186, 105),
    textField("subtotal", 130, 185, 65, 6, 8, "Sous-total : 0 XOF"),
    textField("tax", 130, 193, 65, 6, 8, "Taxes : 0 XOF"),
    textField("total", 120, 204, 75, 10, 13, "TOTAL : 0 XOF"),
    textField("notes", 12, 230, 145, 15, 8, "Référence, mode de règlement et observations"),
    imageField("organization_stamp", 164, 246, 30, 28),
  ];
  const editorial = [
    imageField("organization_logo", 14, 14, 26, 22),
    textField("organization_name", 46, 14, 78, 12, 17, "Nom de votre organisation"),
    textField("organization_address", 46, 29, 90, 6, 8, "Adresse · Ville · Pays"),
    textField("document_label", 14, 55, 150, 20, 27, "FACTURE"),
    textField("document_number", 14, 81, 80, 7, 9, "N° FAC-0001"),
    textField("issue_date", 130, 81, 65, 7, 9, "Date : 26/12/2026"),
    textField("contact_name", 14, 105, 90, 8, 11, "Nom du client"),
    tableField("document_lines", 14, 135, 182, 48),
    textField("total", 118, 200, 78, 14, 18, "TOTAL : 0 XOF"),
    textField("notes", 14, 232, 145, 16, 8, "Conditions et informations complémentaires"),
    imageField("organization_stamp", 164, 250, 30, 26),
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

function compareTemplateFields(current: Template | null, archived: Template | null) {
  const fields = (template: Template | null) => new Map(
    (template?.schemas ?? []).flatMap((page) => page).map((field) => [String(field.name), JSON.stringify(field)] as const),
  );
  const currentFields = fields(current);
  const archivedFields = fields(archived);
  const added = [...currentFields.keys()].filter((name) => !archivedFields.has(name)).length;
  const removed = [...archivedFields.keys()].filter((name) => !currentFields.has(name)).length;
  const changed = [...currentFields.keys()].filter((name) =>
    archivedFields.has(name) && currentFields.get(name) !== archivedFields.get(name),
  ).length;
  return { added, removed, changed };
}

export function PdfTemplateStudio({ organizationId, canManageTemplates }: { organizationId: string; canManageTemplates: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const designerRef = useRef<DesignerInstance | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const assetInputRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<Category>("invoice");
  const [presetId, setPresetId] = useState<StarterPreset>("professional");
  const [templateName, setTemplateName] = useState("Mon modèle personnalisé");
  const [activeTemplate, setActiveTemplate] = useState<Template>(createStarterTemplate);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("Préparation de l’éditeur PDF…");
  const [assets, setAssets] = useState<DocumentAsset[]>([]);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [assetUploading, setAssetUploading] = useState(false);
  const [assetCategory, setAssetCategory] = useState<AssetCategory>("logo");
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [previewDocuments, setPreviewDocuments] = useState<PreviewDocument[]>([]);
  const [previewDocumentsLoading, setPreviewDocumentsLoading] = useState(false);
  const [previewDocumentId, setPreviewDocumentId] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFilename, setPreviewFilename] = useState("document-pactora.pdf");
  const [generatedPdfs, setGeneratedPdfs] = useState<GeneratedPdf[]>([]);
  const [generatedHistoryLoading, setGeneratedHistoryLoading] = useState(false);
  const [generationRefresh, setGenerationRefresh] = useState(0);
  const [archivedPdfLoading, setArchivedPdfLoading] = useState<string | null>(null);
  const historyRequestRef = useRef(0);

  useEffect(() => {
    let active = true;
    setPreviewDocumentsLoading(true);
    setPreviewDocuments([]);
    setPreviewDocumentId("");
    setPreviewUrl(null);
    fetch(`/api/organizations/${organizationId}/document-templates?previewDocuments=${category}`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Documents récents indisponibles.");
        return payload.documents as PreviewDocument[];
      })
      .then((items) => {
        if (!active) return;
        setPreviewDocuments(items);
        setPreviewDocumentId(items[0]?.id ?? "");
      })
      .catch((error) => { if (active) setNotice(error instanceof Error ? error.message : "Impossible de charger les documents récents."); })
      .finally(() => { if (active) setPreviewDocumentsLoading(false); });
    return () => { active = false; };
  }, [organizationId, category]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    let active = true;
    if (!previewDocumentId) {
      setGeneratedPdfs([]);
      setGeneratedHistoryLoading(false);
      return;
    }
    setGeneratedPdfs([]);
    setGeneratedHistoryLoading(true);
    fetch(`/api/organizations/${organizationId}/documents/${previewDocumentId}/pdf?history=1`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Historique des PDF indisponible.");
        return payload.generations as GeneratedPdf[];
      })
      .then((items) => { if (active) setGeneratedPdfs(items); })
      .catch((error) => { if (active) setNotice(error instanceof Error ? error.message : "Impossible de charger l’archive PDF."); })
      .finally(() => { if (active) setGeneratedHistoryLoading(false); });
    return () => { active = false; };
  }, [organizationId, previewDocumentId, generationRefresh]);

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
    let active = true;
    setAssetsLoading(true);
    fetch(`/api/organizations/${organizationId}/document-assets`, { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Bibliothèque indisponible.");
        return payload.assets as DocumentAsset[];
      })
      .then((items) => { if (active) setAssets(items); })
      .catch((error) => { if (active) setNotice(error instanceof Error ? error.message : "Impossible de charger la bibliothèque."); })
      .finally(() => { if (active) setAssetsLoading(false); });
    return () => { active = false; };
  }, [organizationId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || loading) return;
    let cancelled = false;
    let instance: DesignerInstance | null = null;
    void Promise.all([import("@pdfme/ui"), import("@pdfme/schemas")]).then(([ui, schemas]) => {
      if (cancelled) return;
      const plugins = { text: schemas.text, image: schemas.image, signature: schemas.signature, qrcode: schemas.barcodes.qrcode, table: schemas.table, line: schemas.line, rectangle: schemas.rectangle, ellipse: schemas.ellipse };
      instance = new ui.Designer({
        domContainer: container,
        template: activeTemplate,
        plugins,
        options: { zoomLevel: 0.85, sidebarOpen: true, lang: "fr", theme: { token: { colorPrimary: "#572BF2", colorPrimaryBg: "#F0EDFF", colorWhite: "#FFFFFF" } } },
      }) as DesignerInstance;
      designerRef.current = instance;
      setNotice("Éditeur prêt : textes, images, signatures, QR codes et tableaux sont disponibles.");
    }).catch(() => setNotice("Le moteur de conception PDF n’a pas pu démarrer. Rechargez la page."));
    return () => {
      cancelled = true;
      instance?.destroy();
      if (designerRef.current === instance) designerRef.current = null;
      container.replaceChildren();
    };
  }, [activeTemplate, loading]);

  async function loadTemplateHistory() {
    const requestId = ++historyRequestRef.current;
    setHistoryLoading(true);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-templates?history=${category}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Historique indisponible.");
      if (requestId !== historyRequestRef.current) return;
      setVersions(payload.versions as TemplateVersion[]);
      setSelectedVersionId((current) => current && payload.versions.some((item: TemplateVersion) => item.id === current)
        ? current : payload.versions[0]?.id ?? null);
    } catch (error) {
      if (requestId === historyRequestRef.current) setNotice(error instanceof Error ? error.message : "Impossible de charger l’historique.");
    } finally {
      if (requestId === historyRequestRef.current) setHistoryLoading(false);
    }
  }

  useEffect(() => {
    void loadTemplateHistory();
    // The selected category determines the history endpoint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId, category]);

  async function restoreTemplateVersion(version: TemplateVersion) {
    if (!canManageTemplates || restoringVersionId) return;
    const label = version.template_name || version.template_id;
    if (!window.confirm(`Restaurer la version ${version.version} (« ${label} ») ? Le modèle actuellement actif sera conservé dans l’historique.`)) return;
    setRestoringVersionId(version.id);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-templates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore", category, versionId: version.id }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Restauration impossible.");
      if (payload.template.custom_template) {
        setActiveTemplate(payload.template.custom_template as Template);
        setTemplateName(payload.template.template_name || "Modèle restauré");
      } else {
        setActiveTemplate(createStarterTemplate());
        setTemplateName(payload.template.template_name || `Modèle ${payload.template.template_id}`);
      }
      setNotice(payload.template.custom_template
        ? `Version ${version.version} restaurée. La version remplacée est conservée dans l’historique.`
        : `Version ${version.version} restaurée dans le moteur documentaire. Il s’agit d’un modèle catalogue : l’éditeur visuel affiche une structure de travail, pas sa maquette catalogue exacte.`);
      await loadTemplateHistory();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Restauration impossible.");
    } finally {
      setRestoringVersionId(null);
    }
  }


  function addReusableBlock(kind: "signature" | "payment" | "legal" | "delivery") {
    if (loading) return;
    const next = structuredClone(designerRef.current?.getTemplate() ?? activeTemplate) as Template;
    if (!next.schemas[0]) next.schemas[0] = [];
    const dimensions = { signature: [180, 34], payment: [180, 32], legal: [180, 28], delivery: [180, 34] } as const;
    const [width, height] = dimensions[kind];
    let pageIndex = next.schemas.findIndex((candidate) =>
      Boolean(findFreeDocumentBlockPosition(candidate as unknown as Array<Record<string, unknown>>, width, height)),
    );
    let createdPage = false;
    if (pageIndex < 0) {
      next.schemas.push([]);
      pageIndex = next.schemas.length - 1;
      createdPage = true;
    }
    const page = next.schemas[pageIndex] as unknown as Array<Record<string, unknown>>;
    const position = findFreeDocumentBlockPosition(page as unknown as Array<Record<string, unknown>>, width, height) ?? { x: 12, y: 16 };
    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
    const { x, y } = position;
    const fields: Record<typeof kind, Array<Record<string, unknown>>> = {
      signature: [
        textField(`signature_title_${suffix}`, x, y, 85, 6, 9, "SIGNATURE AUTORISÉE"),
        { name: `signature_area_${suffix}`, type: "signature", content: "", position: { x, y: y + 8 }, width: 72, height: 18, required: false, readOnly: false },
        textField(`signature_name_${suffix}`, x + 82, y + 9, 92, 6, 8, "Nom et qualité du signataire"),
        textField(`signature_date_${suffix}`, x + 82, y + 19, 92, 6, 8, "Date : ____ / ____ / ______"),
      ],
      payment: [
        textField(`payment_title_${suffix}`, x, y, 180, 6, 9, "COORDONNÉES DE PAIEMENT"),
        textField(`payment_bank_${suffix}`, x, y + 8, 180, 6, 8, "Banque : ______________________________________________"),
        textField(`payment_account_${suffix}`, x, y + 16, 180, 6, 8, "Compte / IBAN / RIB : __________________________________"),
        textField(`payment_mobile_${suffix}`, x, y + 24, 180, 6, 8, "Mobile Money : ________________________________________"),
      ],
      legal: [
        textField(`legal_title_${suffix}`, x, y, 180, 6, 9, "MENTIONS ET CONDITIONS"),
        textField(`legal_body_${suffix}`, x, y + 8, 180, 18, 7, "Ajoutez ici vos conditions générales, références légales, modalités de règlement ou informations obligatoires."),
      ],
      delivery: [
        textField(`delivery_title_${suffix}`, x, y, 180, 6, 9, "RÉCEPTION / LIVRAISON"),
        textField(`delivery_recipient_${suffix}`, x, y + 9, 88, 6, 8, "Nom du réceptionnaire : __________________"),
        textField(`delivery_date_${suffix}`, x + 94, y + 9, 86, 6, 8, "Date : ____ / ____ / ______"),
        { name: `delivery_signature_${suffix}`, type: "signature", content: "", position: { x: x + 94, y: y + 17 }, width: 78, height: 14, required: false, readOnly: false },
        textField(`delivery_quality_${suffix}`, x, y + 20, 88, 6, 8, "Qualité / observations"),
      ],
    };
    page.push(...fields[kind]);
    const validation = validateCustomPdfTemplate(next);
    if (!validation.valid) {
      setNotice(validation.message);
      return;
    }
    setActiveTemplate(next);
    const labels = { signature: "Zone de signature", payment: "Coordonnées de paiement", legal: "Mentions légales", delivery: "Réception / livraison" };
    setNotice(createdPage
      ? `${labels[kind]} ajoutée sur une nouvelle page, car les pages existantes étaient trop remplies. Le bloc est modifiable dans le Designer ; enregistrez le modèle pour le conserver.`
      : `${labels[kind]} ajoutée dans la première zone libre de la page ${pageIndex + 1}. Le bloc est modifiable dans le Designer ; enregistrez le modèle pour le conserver.`);
  }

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
      await loadTemplateHistory();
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
      const plugins = { text: schemas.text, image: schemas.image, signature: schemas.signature, qrcode: schemas.barcodes.qrcode, table: schemas.table, line: schemas.line, rectangle: schemas.rectangle, ellipse: schemas.ellipse };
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

  async function previewRealDocument() {
    if (!previewDocumentId || previewLoading) return;
    setPreviewLoading(true);
    try {
      const response = await fetch(
        `/api/organizations/${organizationId}/documents/${previewDocumentId}/pdf`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "La génération du document réel a échoué.");
      }
      const blob = await response.blob();
      if (blob.type !== "application/pdf") throw new Error("Le serveur n’a pas retourné un PDF valide.");
      const selected = previewDocuments.find((item) => item.id === previewDocumentId);
      setPreviewFilename(`${(selected?.document_number || "document").replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`);
      setPreviewUrl(URL.createObjectURL(blob));
      setGenerationRefresh((current) => current + 1);
      setNotice("PDF généré et archivé. Son empreinte SHA-256 est conservée pour vérifier son intégrité.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Impossible de générer l’aperçu réel.");
    } finally {
      setPreviewLoading(false);
    }
  }

  async function openArchivedPdf(generation: GeneratedPdf) {
    if (archivedPdfLoading) return;
    setArchivedPdfLoading(generation.id);
    try {
      const response = await fetch(
        `/api/organizations/${organizationId}/documents/${previewDocumentId}/pdf?generationId=${generation.id}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "Impossible de récupérer cette version archivée.");
      }
      const blob = await response.blob();
      if (blob.type !== "application/pdf") throw new Error("Le fichier archivé n’est pas un PDF valide.");
      setPreviewFilename(generation.filename);
      setPreviewUrl(URL.createObjectURL(blob));
      setNotice(`Version archivée vérifiée · SHA-256 ${generation.sha256.slice(0, 16)}…`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Récupération du PDF archivé impossible.");
    } finally {
      setArchivedPdfLoading(null);
    }
  }

  async function uploadAsset(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    form.append("category", assetCategory);
    setAssetUploading(true);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, { method: "POST", body: form });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Téléversement impossible.");
      setAssets((current) => [payload.asset as DocumentAsset, ...current]);
      setNotice("Ressource ajoutée à la bibliothèque privée de l’organisation.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Le téléversement a échoué.");
    } finally {
      setAssetUploading(false);
      if (assetInputRef.current) assetInputRef.current.value = "";
    }
  }

  function updateBackgroundOpacity(asset: DocumentAsset, opacity: number) {
    const safeName = `asset_${asset.id.replace(/-/g, "").slice(0, 12)}`;
    const next = structuredClone(activeTemplate) as Template;
    const basePdf = next.basePdf as unknown as Record<string, unknown>;
    const staticSchema = Array.isArray(basePdf.staticSchema) ? basePdf.staticSchema as Array<Record<string, unknown>> : [];
    const background = staticSchema.find((field) => field.name === safeName);
    if (!background) { setNotice("Appliquez d’abord cette ressource comme fond."); return; }
    background.opacity = Math.max(0.05, Math.min(1, opacity));
    const validation = validateCustomPdfTemplate(next);
    if (!validation.valid) { setNotice(validation.message); return; }
    setActiveTemplate(next);
    setNotice(`Opacité du fond « ${asset.name} » réglée à ${Math.round(opacity * 100)} %.`);
  }

  function getBackgroundOpacity(asset: DocumentAsset) {
    const safeName = `asset_${asset.id.replace(/-/g, "").slice(0, 12)}`;
    const basePdf = activeTemplate.basePdf as unknown as Record<string, unknown>;
    const staticSchema = Array.isArray(basePdf?.staticSchema) ? basePdf.staticSchema as Array<Record<string, unknown>> : [];
    const field = staticSchema.find((item) => item.name === safeName);
    return typeof field?.opacity === "number" ? field.opacity : 0.18;
  }

  async function insertAsset(asset: DocumentAsset) {
    if (!asset.url) { setNotice("Cette ressource n’est pas disponible pour le moment."); return; }
    try {
      const response = await fetch(asset.url);
      if (!response.ok) throw new Error("Impossible de lire cette ressource privée.");
      const template = designerRef.current?.getTemplate();
      if (!template) throw new Error("L’éditeur n’est pas prêt.");
      const next = structuredClone(template) as Template;
      const safeName = `asset_${asset.id.replace(/-/g, "").slice(0, 12)}`;

      if (asset.mimeType === "application/pdf") {
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
        const pdfBytes = new Uint8Array(await response.arrayBuffer());
        const pdf = await pdfjs.getDocument({ data: pdfBytes }).promise;
        try {
          if (pdf.numPages < 1) throw new Error("Ce PDF ne contient aucune page.");
          const page = await pdf.getPage(1);
          const original = page.getViewport({ scale: 1 });
          const ratio = original.width / original.height;
          if (Math.abs(ratio - (210 / 297)) > 0.035) {
            throw new Error("Le fond PDF doit être au format A4 portrait pour conserver les dimensions des champs.");
          }
          const viewport = page.getViewport({ scale: Math.min(1.65, 1200 / Math.max(original.width, original.height)) });
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(viewport.width));
          canvas.height = Math.max(1, Math.floor(viewport.height));
          const context = canvas.getContext("2d");
          if (!context) throw new Error("Conversion du fond PDF indisponible.");
          await page.render({ canvasContext: context, viewport }).promise;
          const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
          canvas.width = 0; canvas.height = 0;
          page.cleanup();
          if (new TextEncoder().encode(dataUrl).byteLength > 180 * 1024) {
            throw new Error("Le fond PDF reste trop lourd après optimisation. Simplifiez le fichier puis réessayez.");
          }
          const basePdf = next.basePdf as unknown as Record<string, unknown>;
          if (typeof basePdf !== "object" || basePdf === null || !("width" in basePdf)) {
            throw new Error("Un fond PDF ne peut être appliqué qu’à un modèle basé sur une page vierge.");
          }
          const staticSchema = Array.isArray(basePdf.staticSchema) ? basePdf.staticSchema as Array<Record<string, unknown>> : [];
          if (staticSchema.some((field) => field.name === safeName)) {
            setNotice("Ce fond est déjà appliqué au modèle.");
            return;
          }
          basePdf.staticSchema = [{
            name: safeName,
            type: "image",
            content: dataUrl,
            position: { x: 0, y: 0 },
            width: 210,
            height: 297,
            rotate: 0,
            opacity: asset.category === "background" ? 0.18 : 1,
            objectFit: "cover",
            objectPosition: "center center",
            readOnly: true,
          }, ...staticSchema];
          const validation = validateCustomPdfTemplate(next);
          if (!validation.valid) throw new Error(validation.message);
          setActiveTemplate(next);
          setNotice("Fond PDF appliqué à toutes les pages du modèle. La première page du PDF est utilisée comme papier à en-tête ; vos tableaux restent paginables.");
          return;
        } finally {
          await pdf.destroy().catch(() => undefined);
        }
      }

      if (!asset.mimeType.startsWith("image/")) {
        setNotice("Ce format ne peut pas être inséré dans le modèle.");
        return;
      }
      const bitmap = await createImageBitmap(await response.blob());
      const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Conversion d’image indisponible.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const dataUrl = canvas.toDataURL(asset.mimeType === "image/jpeg" ? "image/jpeg" : "image/png", 0.84);
      if (new TextEncoder().encode(dataUrl).byteLength > 180 * 1024) {
        throw new Error("Cette image reste trop lourde après optimisation. Réduisez sa taille avant de l’insérer.");
      }
      if (asset.category === "background") {
        const basePdf = next.basePdf as unknown as Record<string, unknown>;
        if (typeof basePdf !== "object" || basePdf === null || !("width" in basePdf)) {
          throw new Error("Un fond image ne peut être appliqué qu’à un modèle basé sur une page vierge.");
        }
        const staticSchema = Array.isArray(basePdf.staticSchema) ? basePdf.staticSchema as Array<Record<string, unknown>> : [];
        if (staticSchema.some((field) => field.name === safeName)) {
          setNotice("Ce fond est déjà appliqué au modèle.");
          return;
        }
        basePdf.staticSchema = [{
          name: safeName, type: "image", content: dataUrl,
          position: { x: 0, y: 0 }, width: 210, height: 297,
          rotate: 0, opacity: 0.18, objectFit: "cover",
          objectPosition: "center center", readOnly: true,
        }, ...staticSchema];
        const validation = validateCustomPdfTemplate(next);
        if (!validation.valid) throw new Error(validation.message);
        setActiveTemplate(next);
        setNotice("Image appliquée comme fond discret sur toutes les pages. Réglez son opacité dans la bibliothèque puis enregistrez le modèle.");
        return;
      }

      const schemas = next.schemas[0] as unknown as Array<Record<string, unknown>>;
      if (schemas.some((field) => field.name === safeName)) {
        setNotice("Cette ressource est déjà insérée dans la première page.");
        return;
      }
      schemas.push({
        name: safeName, type: "image", content: dataUrl,
        position: { x: 15, y: 250 }, width: 35, height: 25,
        rotate: 0, opacity: 1, objectFit: "contain",
        objectPosition: "center center", required: false, readOnly: false,
      });
      const validation = validateCustomPdfTemplate(next);
      if (!validation.valid) throw new Error(validation.message);
      setActiveTemplate(next);
      setNotice("Image insérée dans la première page. Déplacez-la et redimensionnez-la dans le Designer, puis enregistrez le modèle.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Insertion impossible.");
    }
  }

  function assetIsApplied(asset: DocumentAsset) {
    const safeName = `asset_${asset.id.replace(/-/g, "").slice(0, 12)}`;
    const basePdf = activeTemplate.basePdf as unknown as Record<string, unknown>;
    const staticSchema = Array.isArray(basePdf?.staticSchema) ? basePdf.staticSchema as Array<Record<string, unknown>> : [];
    const pageSchemas = activeTemplate.schemas.flat() as unknown as Array<Record<string, unknown>>;
    return staticSchema.some((field) => field.name === safeName) || pageSchemas.some((field) => field.name === safeName);
  }

  function removeAssetFromTemplate(asset: DocumentAsset) {
    const safeName = `asset_${asset.id.replace(/-/g, "").slice(0, 12)}`;
    const next = structuredClone(designerRef.current?.getTemplate() ?? activeTemplate) as Template;
    const basePdf = next.basePdf as unknown as Record<string, unknown>;
    if (Array.isArray(basePdf?.staticSchema)) {
      basePdf.staticSchema = (basePdf.staticSchema as Array<Record<string, unknown>>).filter((field) => field.name !== safeName);
    }
    next.schemas = next.schemas.map((page) =>
      page.filter((field) => (field as unknown as Record<string, unknown>).name !== safeName),
    );
    setActiveTemplate(next);
    setNotice("Ressource retirée du modèle. Le fichier original reste disponible dans la bibliothèque.");
  }

  async function changeAssetCategory(asset: DocumentAsset, category: AssetCategory) {
    if (category === asset.category) return;
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: asset.id, name: asset.name, category }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Modification impossible.");
      setAssets((current) => current.map((item) => item.id === asset.id ? payload.asset as DocumentAsset : item));
      setNotice("Catégorie de la ressource mise à jour.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Modification impossible.");
    }
  }

  async function deleteAsset(asset: DocumentAsset) {
    if (!window.confirm(`Supprimer « ${asset.name} » de la bibliothèque de l’organisation ?`)) return;
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: asset.id }),
      });
      const payload = await response.json();
      if (!response.ok && response.status !== 202) throw new Error(payload.error || "Suppression impossible.");
      setAssets((current) => current.filter((item) => item.id !== asset.id));
      setNotice(payload.error || "Ressource supprimée de la bibliothèque.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Suppression impossible.");
    }
  }

  async function renameAsset(asset: DocumentAsset) {
    const name = window.prompt("Nouveau nom de la ressource", asset.name)?.trim();
    if (!name || name === asset.name) return;
    try {
      const response = await fetch(`/api/organizations/${organizationId}/document-assets`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: asset.id, name, category: asset.category }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Modification impossible.");
      setAssets((current) => current.map((item) => item.id === asset.id ? payload.asset as DocumentAsset : item));
      setNotice("Nom de la ressource mis à jour.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Modification impossible.");
    }
  }

  function formatAssetSize(size: number) {
    return size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} Ko` : `${(size / (1024 * 1024)).toFixed(1)} Mo`;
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
      const inferredName = file.name.replace(/\.json$/i, "").replace(/[-_]+/g, " ").trim();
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

      <section className={styles.historyPanel} aria-labelledby="pactora-template-history-title">
        <div className={styles.historyHeading}>
          <div>
            <p className={styles.eyebrow}>VERSIONS ET RESTAURATION</p>
            <h3 id="pactora-template-history-title">Historique du modèle · {categories.find((item) => item.id === category)?.label}</h3>
            <p>Chaque sauvegarde conserve la version précédente. Une restauration crée elle aussi une nouvelle entrée d’historique.</p>
          </div>
          <button type="button" onClick={() => void loadTemplateHistory()} disabled={historyLoading}>
            {historyLoading ? "Actualisation…" : "Actualiser"}
          </button>
        </div>
        {historyLoading ? <p className={styles.historyEmpty}>Chargement des versions…</p> : versions.length === 0 ? (
          <p className={styles.historyEmpty}>Aucune ancienne version pour cette catégorie. L’historique commence à la première modification d’un modèle déjà enregistré.</p>
        ) : (
          <div className={styles.historyList}>
            {versions.map((version) => {
              const selected = selectedVersionId === version.id;
              const currentTemplate = designerRef.current?.getTemplate() ?? activeTemplate;
              const comparison = version.custom_template
                ? compareTemplateFields(currentTemplate, version.custom_template)
                : null;
              return (
                <article className={`${styles.historyItem} ${selected ? styles.historySelected : ""}`} key={version.id}>
                  <button type="button" className={styles.historySelect} onClick={() => setSelectedVersionId(version.id)} aria-pressed={selected}>
                    <span className={styles.versionNumber}>v{version.version}</span>
                    <span className={styles.versionDetails}>
                      <strong>{version.template_name || version.template_id}</strong>
                      <small>{new Date(version.created_at).toLocaleString("fr-FR")} · {version.template_id}</small>
                    </span>
                    <span className={styles.versionChevron}>{selected ? "−" : "+"}</span>
                  </button>
                  {selected ? (
                    <div className={styles.versionPreview}>
                      <p>{version.custom_template ? `${version.custom_template.schemas?.length ?? 0} page(s) de composition · modèle personnalisé` : "Modèle de catalogue"}</p>
                      {comparison ? <p>Comparaison avec l’éditeur : {comparison.added} champ(s) ajouté(s), {comparison.removed} supprimé(s), {comparison.changed} modifié(s).</p> : null}
                      <div className={styles.versionActions}>
                        <button type="button" onClick={() => {
                          if (!version.custom_template) {
                            setNotice("Cette version utilise un modèle de catalogue. Elle sera restaurée côté serveur, mais son aperçu personnalisé n’est pas disponible.");
                            return;
                          }
                          setActiveTemplate(version.custom_template);
                          setTemplateName(version.template_name || "Modèle historique");
                          setNotice(`Aperçu de la version ${version.version} chargé dans l’éditeur. Enregistrez pour en faire la version active.`);
                        }}>Charger dans l’éditeur</button>
                        {canManageTemplates ? (
                          <button type="button" className={styles.restoreButton} onClick={() => void restoreTemplateVersion(version)} disabled={restoringVersionId !== null}>
                            {restoringVersionId === version.id ? "Restauration…" : "Restaurer cette version"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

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

      <section className={styles.realPreviewPanel} aria-labelledby="pactora-real-preview-title">
        <div className={styles.realPreviewHeading}>
          <div>
            <p className={styles.eyebrow}>RENDU SUR DONNÉES RÉELLES</p>
            <h3 id="pactora-real-preview-title">Prévisualiser un document de l’organisation</h3>
            <p>Choisissez une facture, un devis ou un autre document existant. Le PDF est généré avec ses vraies lignes, ses coordonnées et les ressources de marque disponibles.</p>
          </div>
          <div className={styles.realPreviewControls}>
            <label htmlFor="pactora-preview-document">Document à prévisualiser</label>
            <select
              id="pactora-preview-document"
              value={previewDocumentId}
              onChange={(event) => { setPreviewDocumentId(event.target.value); setPreviewUrl(null); }}
              disabled={previewDocumentsLoading || previewDocuments.length === 0}
            >
              {previewDocuments.length === 0 ? <option value="">{previewDocumentsLoading ? "Chargement…" : "Aucun document disponible"}</option> : null}
              {previewDocuments.map((document) => (
                <option key={document.id} value={document.id}>
                  {document.document_number} · {new Date(document.issue_date).toLocaleDateString("fr-FR")} · {formatMinorAmount(BigInt(document.total_minor), document.currency)}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => void previewRealDocument()} disabled={!previewDocumentId || previewLoading || previewDocumentsLoading}>
              {previewLoading ? "Génération…" : "Générer l’aperçu réel"}
            </button>
          </div>
        </div>
        <p className={styles.realPreviewHint}>L’aperçu reprend le modèle partagé actuellement enregistré. Si vous venez de modifier la maquette, enregistrez-la d’abord pour voir ces changements dans le PDF.</p>
        <div className={styles.generatedHistory}>
          <div className={styles.generatedHistoryHeading}>
            <strong>Historique des PDF générés</strong>
            <span>{generatedHistoryLoading ? "Actualisation…" : `${generatedPdfs.length} version(s)`}</span>
          </div>
          {generatedPdfs.length === 0 ? (
            <p className={styles.realPreviewHint}>Aucun PDF archivé pour ce document. Chaque génération réussie apparaîtra ici avec son empreinte d’intégrité.</p>
          ) : (
            <div className={styles.generatedHistoryList}>
              {generatedPdfs.map((generation) => (
                <div className={styles.generatedHistoryItem} key={generation.id}>
                  <div className={styles.generatedHistoryMeta}>
                    <strong>{new Date(generation.created_at).toLocaleString("fr-FR")}</strong>
                    <span>{generation.filename} · {(generation.size_bytes / 1024).toFixed(1)} Ko</span>
                    <code title={generation.sha256}>SHA-256 · {generation.sha256.slice(0, 24)}…</code>
                  </div>
                  <button type="button" onClick={() => void openArchivedPdf(generation)} disabled={archivedPdfLoading !== null}>
                    {archivedPdfLoading === generation.id ? "Vérification…" : "Ouvrir"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        {previewUrl ? (
          <div className={styles.realPreviewResult}>
            <div className={styles.realPreviewActions}>
              <strong>{previewFilename}</strong>
              <a href={previewUrl} download={previewFilename}>Télécharger le PDF</a>
            </div>
            <iframe title="Aperçu PDF du document réel" src={previewUrl} />
          </div>
        ) : null}
      </section>

      <section className={styles.blockLibrary} aria-labelledby="pactora-blocks-title">
        <div>
          <p className={styles.eyebrow}>COMPOSANTS RÉUTILISABLES</p>
          <h3 id="pactora-blocks-title">Bibliothèque de blocs documentaires</h3>
          <p>Insérez des ensembles de champs prêts à personnaliser. PACTORA cherche automatiquement une zone libre pour éviter de recouvrir vos éléments existants.</p>
        </div>
        <div className={styles.blockGrid}>
          <button type="button" onClick={() => addReusableBlock("signature")} disabled={loading}><strong>Signature</strong><span>Zone manuscrite, nom, qualité et date</span></button>
          <button type="button" onClick={() => addReusableBlock("payment")} disabled={loading}><strong>Coordonnées de paiement</strong><span>Banque, compte et Mobile Money</span></button>
          <button type="button" onClick={() => addReusableBlock("legal")} disabled={loading}><strong>Mentions légales</strong><span>Conditions et informations obligatoires</span></button>
          <button type="button" onClick={() => addReusableBlock("delivery")} disabled={loading}><strong>Réception / livraison</strong><span>Réceptionnaire, date et signature</span></button>
        </div>
      </section>

      <section className={styles.assetLibrary} aria-labelledby="pactora-assets-title">
        <div className={styles.assetHeader}>
          <div>
            <p className={styles.eyebrow}>RESSOURCES DE L’ORGANISATION</p>
            <h3 id="pactora-assets-title">Bibliothèque de marque</h3>
            <p>Logos, signatures, cachets et fonds PDF privés, centralisés pour votre organisation. Le dernier logo PNG/JPEG (2 Mo maximum) est automatiquement utilisé dans les PDF commerciaux standards et personnalisés. Dans un modèle personnalisé, le dernier cachet est injecté dans le champ image <strong>organization_stamp</strong>. Le champ <strong>organization_logo</strong> reçoit automatiquement le logo.</p>
          </div>
          {canManageTemplates ? (
            <div className={styles.assetUpload}>
              <select aria-label="Type de ressource" value={assetCategory} onChange={(event) => setAssetCategory(event.target.value as AssetCategory)}>
                <option value="logo">Logo</option>
                <option value="signature">Signature</option>
                <option value="stamp">Cachet / tampon</option>
                <option value="background">Fond PDF</option>
                <option value="other">Autre</option>
              </select>
              <input ref={assetInputRef} type="file" hidden accept="image/png,image/jpeg,image/webp,application/pdf" onChange={(event) => void uploadAsset(event.target.files?.[0])} />
              <button type="button" className={styles.primary} onClick={() => assetInputRef.current?.click()} disabled={assetUploading}>
                {assetUploading ? "Importation…" : "Ajouter une ressource"}
              </button>
            </div>
          ) : null}
        </div>
        <p className={styles.assetHint}>PNG, JPEG, WebP ou PDF · 8 Mo maximum · fichiers privés. Les images peuvent servir de filigrane avec opacité réglable ; les PDF A4 portrait peuvent être appliqués comme fond répété sur chaque page. SVG refusés pour éviter l’exécution de contenu actif.</p>
        {assetsLoading ? <p className={styles.assetEmpty}>Chargement de la bibliothèque…</p> : assets.length === 0 ? (
          <p className={styles.assetEmpty}>Aucune ressource pour le moment. Ajoutez le logo, les signatures et les cachets de votre organisation.</p>
        ) : (
          <div className={styles.assetGrid}>
            {assets.map((asset) => (
              <article className={styles.assetCard} key={asset.id}>
                <div className={styles.assetPreview}>
                  {asset.url && asset.mimeType.startsWith("image/") ? <img src={asset.url} alt={asset.name} /> : <span>PDF</span>}
                </div>
                <div className={styles.assetMeta}>
                  <strong title={asset.name}>{asset.name}</strong>
                  <span>{formatAssetSize(asset.sizeBytes)}</span>
                  {canManageTemplates ? (
                    <select aria-label={`Catégorie de ${asset.name}`} value={asset.category} onChange={(event) => void changeAssetCategory(asset, event.target.value as AssetCategory)}>
                      <option value="logo">Logo</option><option value="signature">Signature</option><option value="stamp">Cachet / tampon</option><option value="background">Fond PDF</option><option value="other">Autre</option>
                    </select>
                  ) : <span>{asset.category}</span>}
                </div>
                <div className={styles.assetActions}>
                  {asset.mimeType.startsWith("image/") ? <button type="button" onClick={() => void insertAsset(asset)} disabled={!asset.url || loading}>Insérer dans le modèle</button> : asset.mimeType === "application/pdf" ? <button type="button" onClick={() => void insertAsset(asset)} disabled={!asset.url || loading}>Appliquer comme fond</button> : null}
                  {asset.category === "background" && assetIsApplied(asset) ? <label className={styles.assetOpacity}>Opacité du fond <strong>{Math.round(getBackgroundOpacity(asset) * 100)} %</strong><input aria-label={`Opacité du fond ${asset.name}`} type="range" min="0.05" max="1" step="0.05" value={getBackgroundOpacity(asset)} onChange={(event) => updateBackgroundOpacity(asset, Number(event.target.value))} /></label> : null}
                  {assetIsApplied(asset) ? <button type="button" onClick={() => removeAssetFromTemplate(asset)}>Retirer du modèle</button> : null}
                  {canManageTemplates ? <button type="button" onClick={() => void renameAsset(asset)}>Renommer</button> : null}
                  {canManageTemplates ? <button type="button" onClick={() => void deleteAsset(asset)}>Supprimer</button> : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <div className={styles.editorFrame}>
        {loading ? <div className={styles.loading}>Chargement de votre modèle…</div> : null}
        <div ref={containerRef} className={styles.editor} aria-label="Éditeur visuel de modèle PDF" />
      </div>
      <p className={styles.notice} role="status" aria-live="polite">{notice}</p>
      <p className={styles.footnote}>{canManageTemplates ? "Les modèles sont enregistrés au niveau de l’organisation et partagés avec ses membres." : "Vous pouvez concevoir et exporter des modèles. La publication partagée est réservée aux propriétaires, administrateurs et gestionnaires."} L’export PDF ci-dessus utilise des valeurs d’exemple, pas les données d’un client réel.</p>
    </section>
  );
}
