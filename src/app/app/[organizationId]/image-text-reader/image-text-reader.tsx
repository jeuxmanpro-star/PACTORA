"use client";

import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { extractReceiptData, formatReceiptAmountInput, getReceiptAmountSuggestion } from "@/lib/receipt-extraction";
import { ExpenseCreateForm } from "../expense-forms";

type TextBox = {
  id: number;
  text: string;
  confidence: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
};

const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const SUPPORTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export function ImageTextReader({ organizationId, currency, today, suppliers }: {
  organizationId: string;
  currency: string;
  today: string;
  suppliers: { id: string; display_name: string }[];
}) {
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [language, setLanguage] = useState("fra");
  const [boxes, setBoxes] = useState<TextBox[]>([]);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Importez une image contenant du texte pour commencer.");
  const [error, setError] = useState("");

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const output = useMemo(
    () => boxes.filter((box) => selected.includes(box.id)).map((box) => box.text).join("\n"),
    [boxes, selected],
  );

  const receipt = useMemo(() => {
    const selectedBoxes = boxes.filter((box) => selected.includes(box.id));
    return extractReceiptData(
      output.split("\n"),
      currency,
      ocrConfidence,
      selectedBoxes.map((box) => box.confidence),
    );
  }, [output, currency, ocrConfidence, boxes, selected]);
  const safeAmountSuggestion = useMemo(() => getReceiptAmountSuggestion(receipt), [receipt]);
  const [merchantOverride, setMerchantOverride] = useState("");
  const [dateOverride, setDateOverride] = useState(today);
  const [totalOverride, setTotalOverride] = useState("");
  const [currencyOverride, setCurrencyOverride] = useState(currency);

  useEffect(() => {
    setMerchantOverride(receipt.merchant?.value ?? "");
    setDateOverride(receipt.date?.value ?? today);
    setTotalOverride(safeAmountSuggestion
      ? formatReceiptAmountInput(safeAmountSuggestion.amountMinor, receipt.currency.value)
      : "");
    setCurrencyOverride(receipt.currency.value);
  }, [receipt, safeAmountSuggestion, today]);

  function selectImage(event: ChangeEvent<HTMLInputElement>) {
    const nextFile = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!nextFile) return;
    if (!SUPPORTED_TYPES.has(nextFile.type)) {
      setError("Format non pris en charge. Utilisez PNG, JPEG ou WebP.");
      return;
    }
    if (nextFile.size > MAX_IMAGE_BYTES) {
      setError("L’image dépasse la limite de 6 Mo, nécessaire pour la conserver comme justificatif de dépense.");
      return;
    }

    const nextUrl = URL.createObjectURL(nextFile);
    setFile(nextFile);
    setImageUrl(nextUrl);
    setBoxes([]);
    setSelected([]);
    setOcrConfidence(null);
    setImageSize({ width: 0, height: 0 });
    setError("");
    setMessage("Image chargée. Choisissez la langue puis lancez la lecture.");
    const image = new Image();
    image.onload = () => {
      if (image.naturalWidth * image.naturalHeight > 18_000_000) {
        setFile(null);
        setImageUrl(null);
        setError("Image trop grande pour une lecture fluide. Réduisez-la à 18 mégapixels maximum.");
        return;
      }
      setImageSize({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => setError("Impossible de lire cette image.");
    image.src = nextUrl;
  }

  async function recognize() {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setMessage("Chargement du moteur OCR et de son modèle linguistique…");
    try {
      const { createWorker } = await import("tesseract.js");
      const worker = await createWorker(language);
      try {
        setMessage("Lecture en cours dans votre navigateur. Les pixels de l’image ne sont pas envoyés à PACTORA.");
        const result = await worker.recognize(file, {}, { blocks: true, text: true });
        setOcrConfidence(Number.isFinite(result.data.confidence) ? result.data.confidence : null);
        const lines = (result.data.blocks ?? []).flatMap((block) =>
          block.paragraphs.flatMap((paragraph) => paragraph.lines),
        )
          .map((line, index) => ({
            id: index,
            text: line.text.trim(),
            confidence: Math.round(line.confidence),
            x0: line.bbox.x0,
            y0: line.bbox.y0,
            x1: line.bbox.x1,
            y1: line.bbox.y1,
          }))
          .filter((line) => line.text.length > 0);
        setBoxes(lines);
        setSelected(lines.map((line) => line.id));
        setMessage(lines.length
          ? `${lines.length} ligne(s) détectée(s). Touchez un cadre pour inclure ou exclure sa ligne du texte final.`
          : "Aucun texte détecté. Essayez une image plus nette ou une autre langue.");
      } finally {
        await worker.terminate();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La reconnaissance a échoué. Réessayez avec une image plus nette.");
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  function toggleBox(id: number) {
    setSelected((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function selectAll() {
    setSelected(boxes.map((box) => box.id));
  }

  async function copyText() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setMessage("Texte copié dans le presse-papiers.");
    } catch {
      setError("La copie automatique est indisponible. Sélectionnez le texte pour le copier manuellement.");
    }
  }

  function downloadText() {
    if (!output) return;
    const blob = new Blob([output], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-texte-extrait.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <section className="workspace-section" style={{ display: "grid", gap: 16 }}>
      <div className="file-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "end", gap: 14, padding: 18 }}>
        <label style={{ display: "grid", gap: 7, flex: "1 1 240px", fontSize: 12, fontWeight: 700 }}>
          Image à analyser
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={selectImage} />
        </label>
        <label style={{ display: "grid", gap: 7, minWidth: 170, fontSize: 12, fontWeight: 700 }}>
          Langue du document
          <select value={language} onChange={(event) => setLanguage(event.target.value)}>
            <option value="fra">Français</option>
            <option value="eng">Anglais</option>
            <option value="fra+eng">Français + anglais</option>
          </select>
        </label>
        <button className="button-primary" type="button" disabled={!file || !imageSize.width || busy} onClick={recognize}>
          {busy ? "Lecture en cours…" : "Lire le texte"}
        </button>
      </div>

      {error ? <p role="alert" style={{ color: "var(--danger, #b42318)", fontSize: 13 }}>{error}</p> : null}
      <p role="status" aria-live="polite" style={{ margin: 0, color: "var(--muted)", fontSize: 12 }}>{message}</p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 320px), 1fr))", gap: 16, alignItems: "start" }}>
        <section className="file-card" style={{ minWidth: 0, padding: 14, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
            <strong style={{ fontSize: 13 }}>Image et zones détectées</strong>
            {imageSize.width ? <span style={{ color: "var(--muted)", fontSize: 10 }}>{imageSize.width} × {imageSize.height} px</span> : null}
          </div>
          {imageUrl ? (
            <div style={{ display: "inline-block", position: "relative", maxWidth: "100%", justifySelf: "center", lineHeight: 0 }}>
              <img src={imageUrl} alt="Image importée pour la reconnaissance de texte" style={{ display: "block", maxWidth: "100%", maxHeight: "70vh", width: "auto", height: "auto", objectFit: "contain" }} />
              {boxes.map((box) => (
                <button
                  key={box.id}
                  type="button"
                  aria-label={`Ligne ${box.id + 1} : ${box.text}`}
                  aria-pressed={selected.includes(box.id)}
                  onClick={() => toggleBox(box.id)}
                  title={`Ligne ${box.id + 1} · confiance ${box.confidence}% · ${box.text}`}
                  style={{
                    position: "absolute",
                    left: `${(box.x0 / imageSize.width) * 100}%`,
                    top: `${(box.y0 / imageSize.height) * 100}%`,
                    width: `${((box.x1 - box.x0) / imageSize.width) * 100}%`,
                    height: `${((box.y1 - box.y0) / imageSize.height) * 100}%`,
                    padding: 0,
                    border: selected.includes(box.id) ? "2px solid #b7791f" : "1px dashed #667085",
                    background: selected.includes(box.id) ? "rgba(245, 158, 11, .18)" : "rgba(102, 112, 133, .08)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
          ) : (
            <div style={{ minHeight: 260, display: "grid", placeItems: "center", border: "1px dashed var(--line)", borderRadius: 14, color: "var(--muted)", fontSize: 12, textAlign: "center", padding: 20 }}>
              Choisissez une image pour afficher l’aperçu et les cadres de lecture.
            </div>
          )}
          <span style={{ color: "var(--muted)", fontSize: 10 }}>Les cadres sont interactifs : sélectionnez uniquement les lignes à conserver.</span>
        </section>

        <section className="file-card" style={{ minWidth: 0, padding: 14, display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
            <strong style={{ fontSize: 13 }}>Texte extrait</strong>
            <span style={{ color: "var(--muted)", fontSize: 10 }}>{selected.length} / {boxes.length} lignes</span>
          </div>
          <textarea
            value={output}
            onChange={(event) => {
              const next = event.target.value.split("\n");
              let cursor = 0;
              setBoxes((current) => current.map((box) => {
                if (!selected.includes(box.id)) return box;
                const text = next[cursor++] ?? "";
                return { ...box, text };
              }));
            }}
            rows={15}
            placeholder="Le texte reconnu apparaîtra ici. Vous pourrez le corriger avant de l’exporter."
            style={{ width: "100%", minHeight: 300, resize: "vertical", padding: 12, border: "1px solid var(--line)", borderRadius: 12, background: "var(--surface)", color: "var(--text)", font: "inherit", fontSize: 13, lineHeight: 1.6 }}
          />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            <button type="button" className="quiet-button" onClick={selectAll} disabled={!boxes.length}>Tout sélectionner</button>
            <button type="button" className="quiet-button" onClick={copyText} disabled={!output}>Copier</button>
            <button type="button" className="button-primary" onClick={downloadText} disabled={!output}>Exporter en .txt</button>
          </div>
        </section>
      </div>

      <p className="team-governance-note" style={{ margin: 0 }}>
        Traitement local : la reconnaissance s’exécute dans votre navigateur avec Tesseract.js. Le premier lancement télécharge le modèle de langue, qui peut ensuite être conservé dans le cache du navigateur. Aucune image n’est envoyée à un service externe par cet atelier.
      </p>

      {boxes.length > 0 ? (
        <section className="file-card" style={{ display: "grid", gap: 14, padding: 18 }}>
          <div>
            <p className="eyebrow">ANALYSE DU REÇU</p>
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>Champs détectés à partir de cette image</h2>
            <p style={{ color: "var(--muted)", fontSize: 12, marginTop: 5 }}>
              Ces propositions sont calculées depuis les lignes OCR sélectionnées, pas depuis un modèle de reçu prédéfini.
              Vérifiez chaque valeur avant de créer une dépense.
            </p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,210px),1fr))", gap: 12 }}>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 700 }}>
              Fournisseur / commerçant
              <input value={merchantOverride} maxLength={180} onChange={(event) => setMerchantOverride(event.target.value)} placeholder="À confirmer" />
              <small style={{ color: "var(--muted)", fontWeight: 400 }}>
                {receipt.merchant ? "Confiance indicative : " + Math.round(receipt.merchant.confidence * 100) + " % · " + receipt.merchant.evidence : "Aucun nom fiable détecté."}
              </small>
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 700 }}>
              Date du reçu
              <input type="date" value={dateOverride} onChange={(event) => setDateOverride(event.target.value)} />
              <small style={{ color: "var(--muted)", fontWeight: 400 }}>
                {receipt.date ? "Détectée : " + receipt.date.evidence : "Date non détectée ; date du jour proposée."}
              </small>
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 700 }}>
              Montant total
              <input type="number" min="0" step="any" value={totalOverride} onChange={(event) => setTotalOverride(event.target.value)} placeholder="À saisir ou corriger" />
              <small style={{ color: "var(--muted)", fontWeight: 400 }}>
                {safeAmountSuggestion && receipt.totalMinor
                  ? "Proposition validée · OCR " + Math.round(ocrConfidence ?? 0) + " % · " + receipt.totalMinor.evidence
                  : receipt.totalMinor
                    ? "Montant repéré mais confiance insuffisante : saisie manuelle requise · " + Math.round(receipt.totalMinor.confidence * 100) + " %"
                    : "Total non identifié automatiquement."}
              </small>
            </label>
            <label style={{ display: "grid", gap: 5, fontSize: 12, fontWeight: 700 }}>
              Devise
              <input value={currencyOverride} maxLength={3} pattern="[A-Z]{3}" onChange={(event) => setCurrencyOverride(event.target.value.toUpperCase())} />
              <small style={{ color: "var(--muted)", fontWeight: 400 }}>
                {receipt.currency.confidence < 0.5 ? "Devise de l’organisation proposée par défaut." : "Devise détectée : " + receipt.currency.evidence}
              </small>
            </label>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 12 }}>
            <span>Confiance OCR globale : <strong>{ocrConfidence === null ? "indisponible" : Math.round(ocrConfidence) + " %"}</strong></span>
            {receipt.receiptNumber ? <span>Référence : <strong>{receipt.receiptNumber.value}</strong> ({Math.round(receipt.receiptNumber.confidence * 100)} %)</span> : null}
            {receipt.subtotalMinor ? <span>Sous-total détecté : <strong>{formatReceiptAmountInput(receipt.subtotalMinor.value, currencyOverride || currency)} {currencyOverride}</strong></span> : null}
            {receipt.taxMinor ? <span>Taxe détectée : <strong>{formatReceiptAmountInput(receipt.taxMinor.value, currencyOverride || currency)} {currencyOverride}</strong></span> : null}
          </div>
          {totalOverride && merchantOverride.trim() && /^[A-Z]{3}$/.test(currencyOverride) ? (
            <div style={{ display: "grid", gap: 10 }}>
              <p className="team-governance-note" style={{ margin: 0 }}>
                La dépense sera créée en brouillon avec une ligne récapitulative au montant total. Les taxes et le détail du reçu restent dans les notes OCR : vérifiez et ventilez-les dans la dépense avant approbation. Aucune conversion de devise n’est effectuée.
              </p>
              <ExpenseCreateForm
                key={[merchantOverride, dateOverride, totalOverride, currencyOverride].join("|")}
                organizationId={organizationId}
                currency={currencyOverride}
                today={today}
                suppliers={suppliers}
                initialEvidenceFile={file ?? undefined}
                initialValues={{
                  description: "Achat chez " + merchantOverride.slice(0, 160),
                  issueDate: dateOverride || today,
                  category: "other",
                  notes: [
                    "Dépense préparée depuis une photo de reçu avec OCR local.",
                    receipt.receiptNumber ? "Référence détectée : " + receipt.receiptNumber.value : "",
                    receipt.subtotalMinor ? "Sous-total OCR : " + formatReceiptAmountInput(receipt.subtotalMinor.value, currencyOverride) + " " + currencyOverride : "",
                    receipt.taxMinor ? "Taxe OCR : " + formatReceiptAmountInput(receipt.taxMinor.value, currencyOverride) + " " + currencyOverride : "",
                    "Texte OCR à contrôler :",
                    receipt.rawText,
                  ].filter(Boolean).join("\n").slice(0, 5000),
                  lines: [{
                    description: "Montant global du reçu — détail à vérifier",
                    quantity: "1",
                    unitPrice: totalOverride,
                    taxRate: "0",
                  }],
                }}
              />
            </div>
          ) : (
            <p className="team-governance-note" style={{ margin: 0 }}>
              Renseignez un commerçant, un total et une devise ISO pour préparer une dépense. La création reste bloquée tant que les champs essentiels ne sont pas renseignés.
            </p>
          )}
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            La photo originale sera jointe à la dépense lors de sa création, puis conservée dans le coffre privé avec son empreinte SHA-256. La reconnaissance reste locale au navigateur.
          </p>
        </section>
      ) : null}
    </section>
  );
}
