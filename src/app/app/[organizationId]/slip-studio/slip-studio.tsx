"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { uploadDocumentAction } from "../files/actions";
import { issueCommercialVoucherAction } from "./actions";
import { decryptOfflineDraftText, encryptOfflineDraftText, getOfflineDraftEncryptionKey } from "@/lib/offline/crypto";
import { formatMinorAmount } from "@/lib/money";
import {
  changeSlipKind, createSlipDocument, getNextSlipKindIndex, getSlipFormat, getSlipKind, getSlipTemplates, layoutSlip, parseSlipDocument,
  slipFormats, slipKinds, suggestSlipNumber, validateSlip,
  type SlipDocument, type SlipFontKey, type SlipImage, type SlipKindId, type SlipMeasure, type SlipOp, type SlipOverrides, type SlipPage,
} from "@/lib/slip-document";
import { createSlipMeasurer, renderSlipPdf } from "@/lib/slip-document-pdf";
import { disconnectThermalPrinter, encodeThermalRaster, requestThermalSerialPrinter, requestThermalUsbPrinter, sendThermalBytes, type ConnectedThermalPrinter } from "@/lib/thermal-printer";
import styles from "./slip-studio.module.css";

const currencies = ["XOF", "XAF", "EUR", "USD", "CAD", "GBP", "CHF", "MAD", "GNF", "NGN", "GHS", "CDF"];
const paymentMethods = ["Espèces", "Mobile Money", "Carte bancaire", "Virement", "Chèque"];
const fontFamilies: Record<SlipFontKey, { family: string; weight: number }> = {
  sans: { family: "Helvetica, Arial, sans-serif", weight: 400 },
  sansBold: { family: "Helvetica, Arial, sans-serif", weight: 700 },
  serif: { family: "'Times New Roman', Times, serif", weight: 400 },
  serifBold: { family: "'Times New Roman', Times, serif", weight: 700 },
  mono: { family: "'Courier New', Courier, monospace", weight: 400 },
  monoBold: { family: "'Courier New', Courier, monospace", weight: 700 },
};
const tabs = [["content", "Contenu"], ["style", "Style"], ["paper", "Papier"], ["stamp", "Logo & tampon"], ["print", "Sortie"]] as const;
type TabId = (typeof tabs)[number][0];

function today(): { date: string; time: string } {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return { date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
}

/** Re-encodes any accepted picture as a size-capped PNG so the PDF engine and the saved model stay small and safe. */
async function readImageAsPng(file: File, maxSide: number): Promise<SlipImage> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("Choisissez une image PNG, JPEG ou WebP.");
  if (file.size > 8 * 1024 * 1024) throw new Error("L’image dépasse 8 Mo.");
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Cette image est illisible."); });
  const ratio = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * ratio));
  const height = Math.max(1, Math.round(bitmap.height * ratio));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cette image est illisible.");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { dataUrl: canvas.toDataURL("image/png"), width, height };
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function safeFilename(doc: SlipDocument): string {
  const base = (doc.number.trim() || getSlipKind(doc.kind).label).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return base || "document";
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={wide ? styles.fieldWide : styles.field}><span>{label}</span>{children}</label>;
}

function PagePreview({ page, paper, measure, label, onStampDown, onStampKeyDown }: { page: SlipPage; paper: string; measure: SlipMeasure; label: string; onStampDown?: (event: ReactPointerEvent<SVGImageElement>) => void; onStampKeyDown?: (event: ReactKeyboardEvent<SVGImageElement>) => void }) {
  return <svg className={styles.page} viewBox={`0 0 ${page.width} ${page.height}`} role="img" aria-label={label} style={{ background: paper, aspectRatio: `${page.width} / ${page.height}` }} data-slip-page>
    {page.ops.map((op: SlipOp, index) => {
      if (op.type === "text") {
        const font = fontFamilies[op.font];
        const width = measure(op.text, op.font, op.size);
        return <text key={index} x={op.x} y={op.y} fontSize={op.size} fontFamily={font.family} fontWeight={font.weight} fill={op.color} textLength={width > 0.5 ? width : undefined} lengthAdjust="spacingAndGlyphs" xmlSpace="preserve">{op.text}</text>;
      }
      if (op.type === "line") return <line key={index} x1={op.x1} y1={op.y1} x2={op.x2} y2={op.y2} stroke={op.color} strokeWidth={op.width} strokeDasharray={op.dash?.join(" ")} />;
      if (op.type === "rect") return <rect key={index} x={op.x} y={op.y} width={op.w} height={op.h} fill={op.fill ?? "none"} stroke={op.stroke} strokeWidth={op.stroke ? op.strokeWidth ?? 1 : undefined} strokeDasharray={op.dash?.join(" ")} />;
      const stamp = op.role === "stamp";
      return <image key={index} href={op.src} x={op.x} y={op.y} width={op.w} height={op.h} opacity={op.opacity} preserveAspectRatio="none"
        transform={op.rotation ? `rotate(${op.rotation} ${op.x + op.w / 2} ${op.y + op.h / 2})` : undefined}
        className={stamp ? styles.stampImage : undefined} data-slip-stamp={stamp ? "" : undefined} tabIndex={stamp ? 0 : undefined} role={stamp ? "button" : undefined} aria-label={stamp ? "Tampon. Utilisez les flèches pour le déplacer." : undefined} onPointerDown={stamp ? onStampDown : undefined} onKeyDown={stamp ? onStampKeyDown : undefined} />;
    })}
  </svg>;
}

export function SlipStudio({ organizationId, userId, organizationName, canSave, canManage }: { organizationId: string; userId: string; organizationName: string; canSave: boolean; canManage: boolean }) {
  const draftKey = `pactora:slip-studio:${userId}:${organizationId}`;
  const draftWriteVersion = useRef(0);
  const draftScope = useMemo(() => ({ organizationId, userId }), [organizationId, userId]);
  const [doc, setDoc] = useState<SlipDocument | null>(null);
  const [measure, setMeasure] = useState<SlipMeasure | null>(null);
  const [tab, setTab] = useState<TabId>("content");
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState("");
  const [draftStatus, setDraftStatus] = useState<"saving" | "saved" | "error">("saving");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [issuedVoucherId, setIssuedVoucherId] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pointerId: number; svg: SVGSVGElement; dx: number; dy: number } | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const printerRef = useRef<ConnectedThermalPrinter | null>(null);
  const [printerName, setPrinterName] = useState("");
  const [printerBusy, setPrinterBusy] = useState(false);
  const [serialBaudRate, setSerialBaudRate] = useState(9600);
  const [printOpen, setPrintOpen] = useState(false);
  const [printFinished, setPrintFinished] = useState(false);
  const printDialogRef = useRef<HTMLElement>(null);
  const printCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!printOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = printDialogRef.current;
    printCloseRef.current?.focus();

    function handleDialogKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setPrintOpen(false);
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.getAttribute("aria-hidden") !== "true");
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown);
      previouslyFocused?.focus();
    };
  }, [printOpen]);

  useEffect(() => {
    const handleAfterPrint = () => setPrintFinished(true);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  useEffect(() => () => {
    const printer = printerRef.current;
    printerRef.current = null;
    if (printer) void disconnectThermalPrinter(printer).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function initialize() {
      const [measurer, key] = await Promise.all([createSlipMeasurer(), getOfflineDraftEncryptionKey(draftScope)]);
      if (cancelled) return;
      let restored: SlipDocument | null = null;
      try {
        const stored = window.localStorage.getItem(draftKey);
        if (stored) {
          const plaintext = stored.startsWith("pactora:enc:v1:")
            ? await decryptOfflineDraftText(stored, key)
            : stored;
          restored = parseSlipDocument(JSON.parse(plaintext));
          // Migrate existing plaintext local drafts to the encrypted format in place.
          if (restored && !stored.startsWith("pactora:enc:v1:")) {
            const encrypted = await encryptOfflineDraftText(JSON.stringify(restored), key);
            if (!cancelled) window.localStorage.setItem(draftKey, encrypted);
          }
        }
      } catch {
        restored = null;
        if (!cancelled) setNotice({ kind: "error", text: "Le brouillon local n’a pas pu être déchiffré. Un nouveau document vierge est disponible." });
      }
      if (cancelled) return;
      setMeasure(() => measurer);
      setDoc(restored ?? createSlipDocument({ kind: "sales_receipt", issuerName: organizationName, currency: "XOF", ...today() }));
    }
    initialize().catch(() => { if (!cancelled) setNotice({ kind: "error", text: "L’atelier chiffré n’a pas pu démarrer. Rechargez la page." }); });
    return () => { cancelled = true; };
  }, [draftKey, draftScope, organizationName]);

  useEffect(() => {
    if (!doc) return;
    const version = ++draftWriteVersion.current;
    setDraftStatus("saving");
    const timer = window.setTimeout(async () => {
      try {
        const key = await getOfflineDraftEncryptionKey(draftScope);
        const encrypted = await encryptOfflineDraftText(JSON.stringify(doc), key);
        if (version === draftWriteVersion.current) {
          window.localStorage.setItem(draftKey, encrypted);
          setDraftStatus("saved");
        }
      } catch {
        if (version === draftWriteVersion.current) {
          setDraftStatus("error");
          setNotice({ kind: "error", text: "La sauvegarde chiffrée locale est indisponible sur cet appareil." });
        }
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [doc, draftKey, draftScope]);

  const update = useCallback((patch: Partial<SlipDocument>) => setDoc((current) => (current ? { ...current, ...patch } : current)), []);
  const layout = useMemo(() => (doc && measure ? layoutSlip(doc, measure) : null), [doc, measure]);
  const errors = useMemo(() => (doc ? validateSlip(doc) : []), [doc]);

  if (!doc || !measure || !layout) {
    return <section className="workspace-section"><p role="status">{notice?.text ?? "Préparation de l’atelier…"}</p></section>;
  }

  const kind = getSlipKind(doc.kind);
  const format = getSlipFormat(doc.format);
  const templates = getSlipTemplates(doc.kind);
  const totals = layout.totals;
  const money = (value: bigint) => formatMinorAmount(value, doc.currency);
  const text = (key: "title" | "number" | "cashier" | "fromName" | "discount" | "taxRate" | "paymentMethod" | "amountTendered" | "amount" | "totalDue" | "purpose" | "discountValue" | "code" | "validFrom" | "validUntil" | "minimumPurchase" | "conditions" | "footer") =>
    ({ value: doc[key], onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => update({ [key]: event.target.value }) });
  const issuer = (key: keyof SlipDocument["issuer"]) => ({ value: doc.issuer[key], onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update({ issuer: { ...doc.issuer, [key]: event.target.value } }) });
  const party = (key: keyof SlipDocument["party"]) => ({ value: doc.party[key], onChange: (event: ChangeEvent<HTMLInputElement>) => update({ party: { ...doc.party, [key]: event.target.value } }) });
  const override = (patch: SlipOverrides) => update({ overrides: { ...doc.overrides, ...patch } });
  const setLine = (index: number, patch: Partial<SlipDocument["lines"][number]>) => update({ lines: doc.lines.map((line, position) => (position === index ? { ...line, ...patch } : line)) });
  const isVoucher = doc.kind === "purchase_voucher" || doc.kind === "gift_voucher" || doc.kind === "discount_coupon";
  const blocked = errors.length > 0 || busy !== "" || printerBusy;

  async function run(name: string, task: () => Promise<string | void>) {
    setBusy(name);
    setNotice(null);
    try {
      const message = await task();
      if (message) setNotice({ kind: "ok", text: message });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error && error.message ? error.message : "L’opération a échoué. Réessayez." });
    } finally { setBusy(""); }
  }

  async function pdfBlob(): Promise<Blob> {
    const { bytes } = await renderSlipPdf(doc!);
    return new Blob([bytes as BlobPart], { type: "application/pdf" });
  }

  const downloadPdf = () => run("pdf", async () => { downloadBlob(await pdfBlob(), `${safeFilename(doc)}.pdf`); return "PDF téléchargé."; });

  async function connectThermalPrinter() {
    setPrinterBusy(true);
    setNotice(null);
    try {
      const printer = await requestThermalUsbPrinter();
      printerRef.current = printer;
      setPrinterName(printer.name);
      setNotice({ kind: "ok", text: `${printer.name} est connectée. Vous pouvez lancer une impression thermique directe.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Connexion à l’imprimante impossible." });
    } finally { setPrinterBusy(false); }
  }

  async function connectThermalSerialPrinter() {
    setPrinterBusy(true);
    setNotice(null);
    try {
      const printer = await requestThermalSerialPrinter(serialBaudRate);
      printerRef.current = printer;
      setPrinterName(printer.name);
      setNotice({ kind: "ok", text: `${printer.name} est connectée par port série. Vous pouvez lancer une impression thermique directe.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Connexion série à l’imprimante impossible." });
    } finally { setPrinterBusy(false); }
  }

  async function disconnectPrinter() {
    const printer = printerRef.current;
    printerRef.current = null;
    setPrinterName("");
    if (printer) await disconnectThermalPrinter(printer).catch(() => undefined);
  }

  async function renderPageCanvas(svg: SVGSVGElement, targetWidth: number): Promise<HTMLCanvasElement> {
    const viewBox = svg.viewBox.baseVal;
    if (!viewBox.width || !viewBox.height) throw new Error("Aperçu du document introuvable.");
    const targetHeight = Math.max(1, Math.round(targetWidth * viewBox.height / viewBox.width));
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("width", String(targetWidth));
    clone.setAttribute("height", String(targetHeight));
    const markup = new XMLSerializer().serializeToString(clone);
    const bitmap = await createImageBitmap(new Blob([markup], { type: "image/svg+xml;charset=utf-8" }));
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) { bitmap.close(); throw new Error("Impossible de préparer l’image du document."); }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, targetWidth, targetHeight);
    context.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();
    return canvas;
  }

  async function renderThermalPage(svg: SVGSVGElement, targetWidth: number): Promise<Uint8Array> {
    const canvas = await renderPageCanvas(svg, targetWidth);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Impossible de lire l’image préparée.");
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return encodeThermalRaster({ width: canvas.width, height: canvas.height, data: pixels.data });
  }

  const exportDigitalImage = () => run("png", async () => {
    const page = previewRef.current?.querySelector<SVGSVGElement>("[data-slip-page]");
    if (!page) throw new Error("Aucun aperçu disponible.");
    const canvas = await renderPageCanvas(page, 1400);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("L’export PNG a échoué.")), "image/png"));
    downloadBlob(blob, `${safeFilename(doc)}.png`);
    return "Image PNG haute résolution exportée. Pour un document multipage, utilisez le PDF.";
  });

  function generateVoucherCode() {
    const bytes = new Uint8Array(5);
    crypto.getRandomValues(bytes);
    const code = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("").toUpperCase();
    update({ code: `PACT-${code}`, showBarcode: true });
  }

  async function printDirectly() {
    const printer = printerRef.current;
    if (!printer) throw new Error("Connectez d’abord une imprimante thermique compatible.");
    if (!format.thermal) throw new Error("L’impression directe ESC/POS est réservée aux formats de tickets thermiques 58 et 80 mm.");
    const pages = Array.from(previewRef.current?.querySelectorAll<SVGSVGElement>("[data-slip-page]") ?? []);
    if (!pages.length) throw new Error("Aucune page à imprimer.");
    const width = doc!.format === "thermal58" ? 384 : 576;
    setPrinterBusy(true);
    setNotice(null);
    try {
      for (const page of pages) await sendThermalBytes(printer, await renderThermalPage(page, width));
      setNotice({ kind: "ok", text: `${pages.length} ticket(s) envoyé(s) à ${printer.name}.` });
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "L’impression thermique a échoué." });
    } finally { setPrinterBusy(false); }
  }


  const printPdf = () => run("print", async () => {
    const url = URL.createObjectURL(await pdfBlob());
    const frame = document.createElement("iframe");
    frame.className = styles.printFrame;
    frame.title = "Impression";
    frame.src = url;
    frame.onload = () => {
      try {
        frame.contentWindow?.addEventListener("afterprint", () => setPrintFinished(true), { once: true });
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch { window.open(url, "_blank", "noopener"); }
    };
    document.body.append(frame);
    window.setTimeout(() => { frame.remove(); URL.revokeObjectURL(url); }, 120_000);
    return `Fenêtre d’impression ouverte. ${format.tip}`;
  });

  const saveToFiles = () => run("save", async () => {
    const form = new FormData();
    form.set("organizationId", organizationId);
    form.set("title", `${doc.title.trim() || kind.title} ${doc.number.trim()}`.trim().slice(0, 200));
    form.set("documentType", ["sales_receipt", "payment_receipt", "deposit_receipt"].includes(doc.kind) ? "receipt" : "other");
    form.set("file", new File([await pdfBlob()], `${safeFilename(doc)}.pdf`, { type: "application/pdf" }));
    const result = await uploadDocumentAction({}, form);
    if (result.error) throw new Error(result.error);
    return "PDF enregistré dans vos fichiers.";
  });

  const issueVoucher = () => run("issue-voucher", async () => {
    if (!canManage) throw new Error("Vous n’avez pas les droits pour émettre ce bon.");
    if (doc.kind !== "purchase_voucher" && doc.kind !== "gift_voucher" && doc.kind !== "discount_coupon") throw new Error("Type de bon invalide.");
    const code = (doc.code.trim() || `PACTORA-${crypto.randomUUID().replaceAll("-", "").toUpperCase()}`).toUpperCase();
    let valueMode: "stored_value" | "fixed" | "percent";
    let value = doc.amount;
    let percentBasisPoints: number | null = null;
    if (doc.kind === "discount_coupon") {
      valueMode = doc.discountType === "percent" ? "percent" : "fixed";
      value = doc.discountValue;
      if (valueMode === "percent") {
        const normalized = value.trim().replace(",", ".");
        if (!/^\\d{1,3}(?:\\.\\d{1,2})?$/.test(normalized)) throw new Error("Indiquez un pourcentage valide.");
        const [whole, fraction = ""] = normalized.split(".");
        percentBasisPoints = Number(whole) * 100 + Number(fraction.padEnd(2, "0") || "0");
        if (percentBasisPoints < 1 || percentBasisPoints > 10_000) throw new Error("Le pourcentage doit être compris entre 0,01 et 100 %.");
      }
    } else {
      valueMode = "stored_value";
    }
    const result = await issueCommercialVoucherAction({
      organizationId,
      kind: doc.kind,
      code,
      currency: doc.currency,
      valueMode,
      value,
      percentBasisPoints,
      minimumPurchase: doc.minimumPurchase,
      validFrom: doc.validFrom || doc.date,
      validUntil: doc.validUntil || null,
      recipientName: doc.party.name.trim() || null,
      terms: doc.conditions.trim() || null,
    });
    if ("error" in result) throw new Error(result.error);
    setIssuedVoucherId(result.voucherId);
    setDoc((current) => current ? { ...current, number: result.voucherNumber, code: result.code } : current);
    return `Bon émis dans le registre : ${result.voucherNumber}. Conservez son code : ${result.code}.`;
  });

  const exportModel = () => downloadBlob(new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }), `${safeFilename(doc)}.modele.json`);

  const importModel = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run("import", async () => {
      if (file.size > 8 * 1024 * 1024) throw new Error("Ce fichier est trop volumineux pour être un modèle.");
      let parsed: SlipDocument | null = null;
      try { parsed = parseSlipDocument(JSON.parse(await file.text())); } catch { parsed = null; }
      if (!parsed) throw new Error("Ce fichier n’est pas un modèle de reçu ou de bon valide.");
      setDoc(parsed);
      return "Modèle chargé.";
    });
  };

  const restart = () => {
    if (!window.confirm("Effacer cette pièce et repartir d’une page vierge ?")) return;
    const fresh = createSlipDocument({ kind: doc.kind, issuerName: organizationName, currency: doc.currency, ...today() });
    setDoc({ ...fresh, issuer: doc.issuer, logo: doc.logo, templateId: doc.templateId, overrides: doc.overrides, format: doc.format });
    setIssuedVoucherId(null);
    setNotice(null);
  };

  const pickImage = (role: "logo" | "stamp") => (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run("image", async () => {
      const image = await readImageAsPng(file, role === "logo" ? 480 : 900);
      if (role === "logo") update({ logo: image });
      else update({ stamp: { ...image, cx: 0.72, cy: 0.8, widthRatio: format.thermal ? 0.4 : 0.26, rotation: -8, opacity: 0.85 } });
    });
  };

  const stampDown = (event: ReactPointerEvent<SVGImageElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || !doc.stamp) return;
    const box = svg.getBoundingClientRect();
    dragRef.current = { pointerId: event.pointerId, svg, dx: (event.clientX - box.left) / box.width - doc.stamp.cx, dy: (event.clientY - box.top) / box.height - doc.stamp.cy };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const stampMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const box = drag.svg.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, value));
    const cx = clamp((event.clientX - box.left) / box.width - drag.dx);
    const cy = clamp((event.clientY - box.top) / box.height - drag.dy);
    setDoc((current) => (current?.stamp ? { ...current, stamp: { ...current.stamp, cx, cy } } : current));
  };
  const stampUp = () => { dragRef.current = null; };
  const stampKeyDown = (event: ReactKeyboardEvent<SVGImageElement>) => {
    if (!doc.stamp) return;
    const step = event.shiftKey ? 0.05 : 0.01;
    const movement: Record<string, { x: number; y: number }> = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = movement[event.key];
    if (!delta) return;
    event.preventDefault();
    update({ stamp: {
      ...doc.stamp,
      cx: Math.min(1, Math.max(0, doc.stamp.cx + delta.x)),
      cy: Math.min(1, Math.max(0, doc.stamp.cy + delta.y)),
    } });
  };
  const stampRange = (key: "cx" | "cy" | "widthRatio" | "rotation" | "opacity", label: string, min: number, max: number, step: number, show: (value: number) => string) => doc.stamp && (
    <div className={styles.fieldWide}>
      <label htmlFor={`slip-stamp-${key}`}>{label} <span className={styles.value} aria-hidden="true">{show(doc.stamp[key])}</span></label>
      <input id={`slip-stamp-${key}`} type="range" min={min} max={max} step={step} value={doc.stamp[key]} aria-valuetext={show(doc.stamp[key])} onChange={(event) => update({ stamp: { ...doc.stamp!, [key]: Number(event.target.value) } })} />
    </div>
  );

  return <section className={styles.studio} aria-label="Atelier de reçus, tickets et bons">
    <div className={styles.kinds} role="radiogroup" aria-label="Type de pièce">
      {slipKinds.map((item, index) => {
        const selected = item.id === doc.kind;
        const moveKindFocus = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
          const nextIndex = getNextSlipKindIndex(index, event.key);
          if (nextIndex === null) return;
          event.preventDefault();
          const nextKind = slipKinds[nextIndex];
          setDoc((current) => current ? changeSlipKind(current, nextKind.id) : current);
          document.getElementById(`slip-kind-${nextKind.id}`)?.focus();
        };
        return <button key={item.id} id={`slip-kind-${item.id}`} type="button" role="radio" aria-checked={selected}
          tabIndex={selected ? 0 : -1} className={selected ? styles.kindActive : styles.kind}
          onClick={() => setDoc((current) => current ? changeSlipKind(current, item.id) : current)}
          onKeyDown={moveKindFocus}>
          <strong>{item.label}</strong><small>{item.description}</small>
        </button>;
      })}
    </div>

    <div className={styles.columns}>
      <div className={styles.panel}>
        <div className={styles.tabs} role="tablist" aria-label="Réglages">
          {tabs.map(([id, label], index) => <button key={id} type="button" role="tab" id={`slip-tab-${id}`} tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} aria-controls="slip-tabpanel" className={tab === id ? styles.tabActive : styles.tab} onClick={() => setTab(id)} onKeyDown={(event) => {
            const nextIndex = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
            if (nextIndex < 0) return;
            event.preventDefault();
            const nextTab = tabs[nextIndex][0];
            setTab(nextTab);
            document.getElementById(`slip-tab-${nextTab}`)?.focus();
          }}>{label}</button>)}
        </div>
        <div className={styles.panelBody} role="tabpanel" id="slip-tabpanel" aria-labelledby={`slip-tab-${tab}`}>
          {tab === "content" && <>
            <h3 className={styles.heading}>Émetteur</h3>
            <div className={styles.grid}>
              <Field label="Nom ou raison sociale" wide><input maxLength={160} {...issuer("name")} /></Field>
              <Field label="Activité ou slogan" wide><input maxLength={160} {...issuer("tagline")} /></Field>
              <Field label="Adresse" wide><textarea rows={2} maxLength={300} {...issuer("address")} /></Field>
              <Field label="Téléphone"><input maxLength={60} inputMode="tel" {...issuer("phone")} /></Field>
              <Field label="E-mail"><input maxLength={160} inputMode="email" {...issuer("email")} /></Field>
              <Field label="Identifiant fiscal (IFU, RCCM…)" wide><input maxLength={160} {...issuer("taxId")} /></Field>
            </div>

            <h3 className={styles.heading}>Pièce</h3>
            <div className={styles.grid}>
              <Field label="Titre"><input maxLength={60} {...text("title")} /></Field>
              <Field label="Numéro"><input maxLength={40} {...text("number")} /></Field>
              <Field label="Date"><input type="date" value={doc.date} onChange={(event) => update({ date: event.target.value, number: doc.number === suggestSlipNumber(doc.kind, doc.date, doc.time) ? suggestSlipNumber(doc.kind, event.target.value, doc.time) : doc.number })} /></Field>
              <Field label="Heure"><input type="time" value={doc.time} onChange={(event) => update({ time: event.target.value })} /></Field>
              <Field label="Devise"><select value={doc.currency} onChange={(event) => update({ currency: event.target.value })}>{[...new Set([...currencies, doc.currency])].map((code) => <option key={code}>{code}</option>)}</select></Field>
              <Field label={doc.kind === "sales_receipt" ? "Caissier" : "Émis par"}><input maxLength={160} {...text("cashier")} /></Field>
              <Field label={kind.partyLabel}><input maxLength={160} {...party("name")} /></Field>
              <Field label="Téléphone"><input maxLength={60} inputMode="tel" {...party("phone")} /></Field>
              {doc.kind === "gift_voucher" && <Field label="De la part de" wide><input maxLength={160} {...text("fromName")} /></Field>}
            </div>

            {doc.kind === "sales_receipt" && <>
              <h3 className={styles.heading}>Articles</h3>
              <ul className={styles.lines}>
                {doc.lines.map((line, index) => <li key={index} className={styles.line}>
                  <input aria-label={`Désignation de l’article ${index + 1}`} placeholder="Désignation" maxLength={200} value={line.label} onChange={(event) => setLine(index, { label: event.target.value })} />
                  <input aria-label={`Quantité de l’article ${index + 1}`} placeholder="Qté" inputMode="decimal" maxLength={20} value={line.quantity} onChange={(event) => setLine(index, { quantity: event.target.value })} />
                  <input aria-label={`Prix unitaire de l’article ${index + 1}`} placeholder="Prix" inputMode="decimal" maxLength={24} value={line.unitPrice} onChange={(event) => setLine(index, { unitPrice: event.target.value })} />
                  <output aria-label={`Total de l’article ${index + 1}`}>{totals.lineTotals[index] === null || totals.lineTotals[index] === undefined ? "—" : money(totals.lineTotals[index]!)}</output>
                  <button type="button" className={styles.remove} aria-label={`Retirer l’article ${index + 1}`} disabled={doc.lines.length === 1} onClick={() => update({ lines: doc.lines.filter((_, position) => position !== index) })}>×</button>
                </li>)}
              </ul>
              <button type="button" className={styles.ghost} disabled={doc.lines.length >= 200} onClick={() => update({ lines: [...doc.lines, { label: "", quantity: "1", unitPrice: "" }] })}>+ Ajouter un article</button>
              <div className={styles.grid}>
                <Field label="Remise (montant)"><input inputMode="decimal" maxLength={24} {...text("discount")} /></Field>
                <Field label="Taxe (%)"><input inputMode="decimal" maxLength={10} placeholder="18" {...text("taxRate")} /></Field>
                <label className={styles.check}><input type="checkbox" checked={doc.taxIncluded} onChange={(event) => update({ taxIncluded: event.target.checked })} />Les prix incluent la taxe</label>
                <Field label="Mode de paiement"><input list="slip-payment-methods" maxLength={60} {...text("paymentMethod")} /></Field>
                <Field label="Montant reçu"><input inputMode="decimal" maxLength={24} {...text("amountTendered")} /></Field>
                <Field label="Note" wide><textarea rows={2} maxLength={600} {...text("purpose")} /></Field>
              </div>
              <dl className={styles.totals}>
                <div><dt>Sous-total</dt><dd>{money(totals.subtotal)}</dd></div>
                {totals.discount > 0n && <div><dt>Remise</dt><dd>- {money(totals.discount)}</dd></div>}
                {totals.tax > 0n && <div><dt>{doc.taxIncluded ? "Dont taxe" : "Taxe"}</dt><dd>{money(totals.tax)}</dd></div>}
                <div className={styles.grand}><dt>Total</dt><dd>{money(totals.total)}</dd></div>
                {totals.change !== null && <div><dt>Monnaie à rendre</dt><dd>{money(totals.change)}</dd></div>}
              </dl>
            </>}

            {(doc.kind === "payment_receipt" || doc.kind === "deposit_receipt") && <>
              <h3 className={styles.heading}>Montant</h3>
              <div className={styles.grid}>
                <Field label={doc.kind === "deposit_receipt" ? "Montant déposé" : "Montant reçu"}><input inputMode="decimal" maxLength={24} {...text("amount")} /></Field>
                <Field label="Mode de paiement"><input list="slip-payment-methods" maxLength={60} {...text("paymentMethod")} /></Field>
                {doc.kind === "deposit_receipt" && <Field label="Montant total dû"><input inputMode="decimal" maxLength={24} {...text("totalDue")} /></Field>}
                {doc.kind === "deposit_receipt" && totals.remaining !== null && <p className={styles.hint}>Reste à payer : <strong>{money(totals.remaining)}</strong></p>}
                <Field label="Motif" wide><textarea rows={2} maxLength={600} {...text("purpose")} /></Field>
              </div>
            </>}

            {isVoucher && <>
              <h3 className={styles.heading}>{doc.kind === "discount_coupon" ? "Réduction" : "Valeur"}</h3>
              <div className={styles.grid}>
                {doc.kind === "discount_coupon" ? <>
                  <Field label="Type de réduction"><select value={doc.discountType} onChange={(event) => update({ discountType: event.target.value as SlipDocument["discountType"] })}><option value="percent">Pourcentage</option><option value="amount">Montant</option></select></Field>
                  <Field label={doc.discountType === "percent" ? "Réduction (%)" : "Réduction (montant)"}><input inputMode="decimal" maxLength={24} {...text("discountValue")} /></Field>
                </> : <Field label="Valeur du bon"><input inputMode="decimal" maxLength={24} {...text("amount")} /></Field>}
                <Field label="Achat minimum"><input inputMode="decimal" maxLength={24} {...text("minimumPurchase")} /></Field>
                <Field label={doc.kind === "gift_voucher" ? "Message" : "Accroche"} wide><textarea rows={2} maxLength={600} {...text("purpose")} /></Field>
                <div className={styles.codeField}><Field label="Code"><input maxLength={40} {...text("code")} /></Field><button type="button" className={styles.ghost} onClick={generateVoucherCode}>Générer un code</button></div>
                <label className={styles.check}><input type="checkbox" checked={doc.showBarcode} onChange={(event) => update({ showBarcode: event.target.checked })} />Afficher le code-barres</label>
                <Field label="Valable à partir du"><input type="date" {...text("validFrom")} /></Field>
                <Field label="Valable jusqu’au"><input type="date" {...text("validUntil")} /></Field>
                <Field label="Conditions d’utilisation" wide><textarea rows={3} maxLength={1200} {...text("conditions")} /></Field>
              </div>
            </>}

            <h3 className={styles.heading}>Bas de page</h3>
            <div className={styles.grid}>
              <Field label="Message de fin" wide><textarea rows={2} maxLength={400} {...text("footer")} /></Field>
              {doc.kind !== "sales_receipt" && doc.kind !== "discount_coupon" && doc.kind !== "gift_voucher" && <label className={styles.check}><input type="checkbox" checked={doc.showAmountInWords} onChange={(event) => update({ showAmountInWords: event.target.checked })} />Montant en toutes lettres</label>}
              <label className={styles.check}><input type="checkbox" checked={doc.showSignature} onChange={(event) => update({ showSignature: event.target.checked })} />Zone de signature</label>
            </div>
            <datalist id="slip-payment-methods">{paymentMethods.map((method) => <option key={method} value={method} />)}</datalist>
          </>}

          {tab === "style" && <>
            <h3 className={styles.heading}>{templates.length} styles</h3>
            <div className={styles.templates} role="radiogroup" aria-label="Style">
              {templates.map((template) => <button key={template.id} type="button" role="radio" aria-checked={template.id === doc.templateId} title={template.description} className={template.id === doc.templateId ? styles.templateActive : styles.template} onClick={() => update({ templateId: template.id, overrides: {} })}>
                <span className={styles.swatch} style={{ background: template.accent }} aria-hidden="true" />{template.name}
              </button>)}
            </div>
            <h3 className={styles.heading}>Ajuster ce style</h3>
            <div className={styles.grid}>
              <Field label="Couleur principale"><input type="color" value={doc.overrides.accent ?? layout.style.accent} disabled={format.thermal} onChange={(event) => override({ accent: event.target.value })} /></Field>
              <Field label="Couleur du papier"><input type="color" value={doc.overrides.paper ?? layout.style.paper} disabled={format.thermal} onChange={(event) => override({ paper: event.target.value })} /></Field>
              <Field label="En-tête"><select value={layout.style.header} onChange={(event) => override({ header: event.target.value as SlipOverrides["header"] })}><option value="split">Deux colonnes</option><option value="centered">Centré</option><option value="band">Bandeau</option><option value="minimal">Discret</option></select></Field>
              <Field label="Cadre"><select value={layout.style.border} disabled={format.thermal} onChange={(event) => override({ border: event.target.value as SlipOverrides["border"] })}><option value="solid">Trait simple</option><option value="double">Double trait</option><option value="dashed">Pointillés</option><option value="none">Sans cadre</option></select></Field>
              <Field label="Police"><select value={layout.style.typography} onChange={(event) => override({ typography: event.target.value as SlipOverrides["typography"] })}><option value="modern">Moderne</option><option value="editorial">Éditoriale</option><option value="classic">Classique</option><option value="mono">Machine à écrire</option></select></Field>
              <Field label="Espacement"><select value={layout.style.density} onChange={(event) => override({ density: event.target.value as SlipOverrides["density"] })}><option value="airy">Aéré</option><option value="balanced">Équilibré</option><option value="compact">Compact</option></select></Field>
            </div>
            {format.thermal && <p className={styles.hint}>Sur un ticket thermique, l’impression se fait en noir : les couleurs et le cadre ne s’appliquent pas.</p>}
            {Object.keys(doc.overrides).length > 0 && <button type="button" className={styles.ghost} onClick={() => update({ overrides: {} })}>Revenir au style d’origine</button>}
          </>}

          {tab === "paper" && <>
            <h3 className={styles.heading}>Format du papier</h3>
            <div className={styles.formats} role="radiogroup" aria-label="Format du papier">
              {slipFormats.map((item) => <button key={item.id} type="button" role="radio" aria-checked={item.id === doc.format} className={item.id === doc.format ? styles.formatActive : styles.format} onClick={() => update({ format: item.id })}>{item.label}</button>)}
            </div>
            <dl className={styles.advice}>
              <div><dt>Imprimante</dt><dd>{format.printer}</dd></div>
              <div><dt>Papier</dt><dd>{format.paper}</dd></div>
              <div><dt>Conseil</dt><dd>{format.tip}</dd></div>
              <div><dt>Résultat</dt><dd>{layout.pages.length > 1 ? `${layout.pages.length} pages` : format.heightMm === null ? `1 ticket de ${Math.round((layout.pages[0].height * 25.4) / 72)} mm de long` : "1 page"}</dd></div>
            </dl>
          </>}

          {tab === "print" && <>
            <h3 className={styles.heading}>Impression physique directe</h3>
            <p className={styles.hint}>PACTORA peut envoyer le ticket en commandes ESC/POS à une imprimante thermique compatible par USB ou port série. La connexion est locale au navigateur : aucune facture ni donnée du ticket n’est envoyée à un service d’impression distant.</p>
            <div className={styles.grid}><Field label="Débit du port série"><select value={serialBaudRate} onChange={event => setSerialBaudRate(Number(event.target.value))}><option value={9600}>9 600 bauds</option><option value={19200}>19 200 bauds</option><option value={38400}>38 400 bauds</option><option value={57600}>57 600 bauds</option><option value={115200}>115 200 bauds</option></select></Field></div>
            <div className={styles.printerCard}>
              <span className={printerName ? styles.printerOnline : styles.printerOffline} aria-hidden="true" />
              <div><strong>{printerName || "Aucune imprimante connectée"}</strong><small>{printerName ? "Connexion USB active dans cet onglet" : "Choisissez une imprimante USB compatible"}</small></div>
            </div>
            <div className={styles.row}>
              {!printerName ? <>
                <button type="button" className={styles.primary} disabled={printerBusy} onClick={() => void connectThermalPrinter()}>{printerBusy ? "Connexion…" : "Connecter en USB"}</button>
                <button type="button" className={styles.ghost} disabled={printerBusy} onClick={() => void connectThermalSerialPrinter()}>{printerBusy ? "Connexion…" : "Connecter en port série"}</button>
              </> : <button type="button" className={styles.ghost} disabled={printerBusy} onClick={() => void disconnectPrinter()}>Déconnecter</button>}
              <button type="button" className={styles.primary} disabled={!printerName || printerBusy || !format.thermal || errors.length > 0} onClick={() => void printDirectly()}>{printerBusy ? "Transmission…" : "Imprimer le ticket maintenant"}</button>
            </div>
            {!format.thermal && <p className={styles.hint}>Sélectionnez un rouleau thermique 58 ou 80 mm dans l’onglet Papier pour activer l’envoi direct.</p>}
            <div className={styles.printerNotes}>
              <strong>Compatibilité et limites</strong>
              <ul>
                <li>Chrome ou Edge sur ordinateur, depuis HTTPS ou localhost.</li>
                <li>USB : interface imprimante avec sortie bulk ESC/POS. Port série : choisissez le débit configuré sur l’imprimante ou son adaptateur.</li>
                <li>Certains pilotes Windows monopolisent le port USB : dans ce cas, utilisez l’impression système PDF.</li>
                <li>Le modèle et le protocole exacts de l’imprimante déterminent la compatibilité, la coupe et les caractères disponibles.</li>
              </ul>
            </div>
          </>}
          {tab === "stamp" && <>
            <h3 className={styles.heading}>Logo</h3>
            <div className={styles.row}>
              <label className={styles.upload}>{doc.logo ? "Changer le logo" : "Ajouter un logo"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage("logo")} /></label>
              {doc.logo && <button type="button" className={styles.ghost} onClick={() => update({ logo: null })}>Retirer le logo</button>}
            </div>
            <h3 className={styles.heading}>Tampon ou cachet</h3>
            <p className={styles.hint}>Utilisez un PNG à fond transparent, par exemple celui exporté depuis l’atelier de tampons. Faites-le glisser sur l’aperçu pour le placer.</p>
            <div className={styles.row}>
              <label className={styles.upload}>{doc.stamp ? "Changer le tampon" : "Ajouter un tampon"}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={pickImage("stamp")} /></label>
              {doc.stamp && <button type="button" className={styles.ghost} onClick={() => update({ stamp: null })}>Retirer le tampon</button>}
            </div>
            {doc.stamp && <div className={styles.grid}>
              {stampRange("cx", "Position horizontale", 0, 1, 0.01, (value) => `${Math.round(value * 100)} %`)}
              {stampRange("cy", "Position verticale", 0, 1, 0.01, (value) => `${Math.round(value * 100)} %`)}
              {stampRange("widthRatio", "Taille", 0.05, 1, 0.01, (value) => `${Math.round(value * 100)} %`)}
              {stampRange("rotation", "Rotation", -180, 180, 1, (value) => `${value}°`)}
              {stampRange("opacity", "Opacité", 0.1, 1, 0.05, (value) => `${Math.round(value * 100)} %`)}
            </div>}
          </>}
        </div>
      </div>

      <div className={styles.work}>
        <div className={styles.toolbar}>
          <button type="button" className={styles.primary} disabled={blocked} onClick={() => { setPrintFinished(false); setPrintOpen(true); }}>Préparer la sortie</button>
          <button type="button" className={styles.ghost} disabled={blocked} onClick={exportDigitalImage}>{busy === "png" ? "Création…" : "Exporter en PNG"}</button>
          <button type="button" className={styles.ghost} disabled={blocked} onClick={() => { setPrintFinished(false); setPrintOpen(true); }}>Imprimer</button>
          {canSave && <button type="button" className={styles.ghost} disabled={blocked} onClick={saveToFiles}>{busy === "save" ? "Enregistrement…" : "Enregistrer dans mes fichiers"}</button>}
          {isVoucher && canManage && <button type="button" className={styles.primary} disabled={blocked || issuedVoucherId !== null} onClick={issueVoucher}>{issuedVoucherId ? "Bon émis dans le registre" : busy === "issue-voucher" ? "Émission…" : "Émettre dans le registre"}</button>}
          <span className={styles.spacer} />
          <button type="button" className={styles.ghost} onClick={exportModel}>Exporter le modèle</button>
          <button type="button" className={styles.ghost} onClick={() => importRef.current?.click()}>Importer un modèle</button>
          <input ref={importRef} type="file" accept="application/json,.json" hidden onChange={importModel} />
          <button type="button" className={styles.ghost} onClick={restart}>Nouvelle pièce</button>
        </div>
        {notice && <p className={notice.kind === "ok" ? styles.ok : styles.error} role={notice.kind === "ok" ? "status" : "alert"}>{notice.text}</p>}
        {errors.length > 0 && <div className={styles.problems} role="status"><strong>À compléter avant d’imprimer</strong><ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul></div>}
        <div className={styles.zoom}>
          <span className={draftStatus === "error" ? styles.draftError : styles.draftStatus} role="status" aria-live="polite">{draftStatus === "saving" ? "Sauvegarde locale…" : draftStatus === "saved" ? "Brouillon sauvegardé sur cet appareil" : "Sauvegarde locale indisponible"}</span>
          <button type="button" className={styles.ghost} aria-label="Réduire l’aperçu" disabled={zoom <= 0.5} onClick={() => setZoom((value) => Math.max(0.5, Math.round((value - 0.25) * 100) / 100))}>−</button>
          <output aria-label="Taille de l’aperçu">{Math.round(zoom * 100)} %</output>
          <button type="button" className={styles.ghost} aria-label="Agrandir l’aperçu" disabled={zoom >= 2.5} onClick={() => setZoom((value) => Math.min(2.5, Math.round((value + 0.25) * 100) / 100))}>+</button>
          <span className={styles.hint}>{format.label} · {layout.style.templateName}</span>
        </div>
        <div ref={previewRef} className={styles.preview} data-medium={format.thermal ? "thermal" : isVoucher ? "voucher" : "paper"} onPointerMove={stampMove} onPointerUp={stampUp} onPointerCancel={stampUp}>
          {layout.pages.map((page, index) => <div key={index} className={styles.sheet} style={{ width: `${page.width * 1.3333 * zoom}px` }}>
            <PagePreview page={page} paper={layout.style.paper} measure={measure} label={`Aperçu de la page ${index + 1} sur ${layout.pages.length}`} onStampDown={index === layout.pages.length - 1 ? stampDown : undefined} onStampKeyDown={index === layout.pages.length - 1 ? stampKeyDown : undefined} />
          </div>)}
        </div>
      </div>
      {printOpen && <div className={styles.printOverlay} role="dialog" aria-modal="true" aria-labelledby="native-print-title">
        <button type="button" className={styles.printBackdrop} aria-label="Fermer l’atelier de sortie" onClick={() => setPrintOpen(false)} />
        <section ref={printDialogRef} className={styles.printStudio} tabIndex={-1}>
          <header className={styles.printHeader}>
            <div><span className={styles.printEyebrow}>PACTORA · DOCUMENT OUTPUT</span><h2 id="native-print-title">Centre de sortie</h2><p>Votre document est prêt. Vérifiez son rendu avant de le télécharger ou de l’imprimer.</p></div>
            <button ref={printCloseRef} type="button" className={styles.printClose} onClick={() => setPrintOpen(false)} aria-label="Fermer le centre de sortie">×</button>
          </header>
          <div className={styles.printBody}>
            <div className={styles.virtualPrinter}>
              <div className={styles.printerTop}><span/><span/><span/><b>PACTORA PRINT</b><i/></div>
              <div className={styles.printerSlot}><span/></div>
              <div className={styles.paperStage}>
                <div className={`${styles.paperRoll} ${format.thermal ? styles.paperThermal : isVoucher ? styles.paperVoucher : styles.paperSheet}`}><div className={styles.paperPerforation}/><div className={styles.paperContent}>
                  <div className={styles.paperBrand}>PACTORA</div>
                  <div className={styles.paperKind}>{kind.title}</div>
                  <div className={styles.paperMeta}>{doc.number || "Document sans numéro"} · {format.label}</div>
                  <div className={styles.paperPreview}><PagePreview page={layout.pages[0]} paper={layout.style.paper} measure={measure} label="Aperçu du document dans l’imprimante virtuelle" /></div>
                  {layout.pages.length > 1 && <div className={styles.paperPages}>+ {layout.pages.length - 1} page(s) supplémentaire(s)</div>}
                </div></div>
              </div>
              <div className={styles.printerBase}><span className={styles.printerStatusDot}/><span>{printFinished ? "Sortie lancée" : "Document prêt à produire"}</span><span className={styles.printerModel}>{format.thermal ? "THERMAL" : "SHEET"}</span></div>
            </div>
            <aside className={styles.printDetails}>
              <div className={styles.printReady} role="status" aria-live="polite"><span className={styles.printReadyDot}/><div><strong>{printFinished ? "Impression lancée" : "Document prêt"}</strong><small>{printFinished ? "La boîte d’impression a été utilisée ou fermée." : "Vérification du document terminée côté PACTORA."}</small></div></div>
              <dl className={styles.printSpecs}>
                <div><dt>Type</dt><dd>{kind.title}</dd></div>
                <div><dt>Support</dt><dd>{format.label}</dd></div>
                <div><dt>Pages</dt><dd>{layout.pages.length}</dd></div>
                <div><dt>Numéro</dt><dd>{doc.number || "—"}</dd></div>
                <div><dt>Fichier</dt><dd>{safeFilename(doc)}.pdf</dd></div>
              </dl>
              <div className={styles.printActions}>
                <button type="button" className={styles.primary} disabled={blocked} onClick={() => void downloadPdf()}>{busy === "pdf" ? "Préparation du PDF…" : "Télécharger le PDF"}</button>
                <button type="button" className={styles.ghost} disabled={blocked} onClick={() => void printPdf()}>{busy === "print" ? "Ouverture…" : "Lancer l’impression"}</button>
                <button type="button" className={styles.ghost} disabled={blocked} onClick={() => void exportDigitalImage()}>{busy === "png" ? "Préparation…" : "Exporter une image PNG"}</button>
              </div>
              <p className={styles.printFootnote}>L’imprimante virtuelle PACTORA anime et prévisualise la sortie. L’impression physique est ensuite confiée au système d’impression de votre appareil ; PACTORA ne prétend pas contrôler le matériel ni détecter si le papier est réellement sorti.</p>
            </aside>
          </div>
        </section>
      </div>}
    </div>
  </section>;
}
