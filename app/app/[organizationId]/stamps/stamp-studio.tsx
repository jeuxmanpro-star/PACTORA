"use client";

import { useActionState, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "./stamp-studio.module.css";
import { PdfStampPlacementEditor } from "./pdf-stamp-placement-editor";
import { StampDesigner } from "./stamp-designer";
import { applyStampToPdfAction, archiveStampAssetAction, saveStampAssetAction, type ApplyStampToPdfState } from "./actions";
import { uploadDocumentAction, type UploadDocumentState } from "@/app/app/[organizationId]/files/actions";
import { stampTemplatePresets } from "@/lib/document-template-catalog";
import type { StampDesign } from "@/lib/stamp-design";

type Shape = "circle" | "rectangle" | "oval";
type StampFont = "Arial, sans-serif" | "Georgia, serif" | "Courier New, monospace" | "Trebuchet MS, sans-serif";
type StampColor = "navy" | "black" | "green" | "red";

const colors: Record<StampColor, string> = {
  navy: "#18284b",
  black: "#242424",
  green: "#24664d",
  red: "#9c3434",
};

function safeFileName(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "pactora-cachet";
}

export function StampStudio({ organizationId, organizationName, savedStamps, pdfDocuments }: { organizationId: string; organizationName: string; savedStamps: Array<{ id: string; name: string; url: string; mimeType: string; createdAt: string; design: StampDesign | null }>; pdfDocuments: Array<{ id: string; title: string; versionId: string; versionNumber: number; filename: string }> }) {
  const router = useRouter();
  const [applyState, applyAction, applyPending] = useActionState<ApplyStampToPdfState, FormData>(applyStampToPdfAction, {});
  const [uploadState, uploadAction, uploadPending] = useActionState<UploadDocumentState, FormData>(uploadDocumentAction, {});
  const svgRef = useRef<SVGSVGElement>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [editingStamp, setEditingStamp] = useState<{ id: string; name: string; design: StampDesign } | null>(null);
  const [shape, setShape] = useState<Shape>("circle");
  const [presetId, setPresetId] = useState<string>(stampTemplatePresets[0].id);
  const [fontFamily, setFontFamily] = useState<StampFont>("Arial, sans-serif");
  const [borderWeight, setBorderWeight] = useState(18);
  const [inkOpacity, setInkOpacity] = useState(1);
  const [centerText, setCenterText] = useState("OFFICIEL");
  const [organization, setOrganization] = useState(organizationName.slice(0, 48));
  const [topLine, setTopLine] = useState("DOCUMENT OFFICIEL");
  const [bottomLine, setBottomLine] = useState("SERVICE ADMINISTRATIF");
  const [reference, setReference] = useState("BURKINA FASO");
  const [color, setColor] = useState<StampColor>("navy");
  const [logo, setLogo] = useState<string | null>(null);
  const [logoName, setLogoName] = useState("");
  const [importedStamp, setImportedStamp] = useState<string | null>(null);
  const [importedStampName, setImportedStampName] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => { if (applyState.success) router.refresh(); }, [applyState.success, router]);
  useEffect(() => { if (uploadState.documentId) router.refresh(); }, [uploadState.documentId, router]);
  const saveDesignerToLibrary = useCallback(async (file: File, name: string, designJson: string) => {
    const formData = new FormData();
    formData.set("organizationId", organizationId);
    formData.set("name", name.trim().slice(0, 120) || "Tampon sans nom");
    formData.set("file", file);
    formData.set("designJson", designJson);
    try {
      const result = await saveStampAssetAction(formData);
      if (result.success) router.refresh();
      return result;
    } catch {
      return { error: "L’enregistrement a échoué. Vérifiez votre connexion et réessayez." };
    }
  }, [organizationId, router]);

  const ink = colors[color];
  const stampName = useMemo(() => safeFileName(organization), [organization]);

  function importLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMessage("Format non pris en charge. Utilisez PNG, JPEG ou WebP.");
      event.target.value = "";
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setMessage("Le logo doit peser 2 Mo maximum.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogo(reader.result);
        setLogoName(file.name);
        setMessage("Logo importé dans l’aperçu. Il ne sera pas envoyé au serveur.");
      }
    };
    reader.onerror = () => setMessage("Impossible de lire ce fichier.");
    reader.readAsDataURL(file);
  }

  function importExistingStamp(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setMessage("Format non pris en charge. Utilisez PNG, JPEG ou WebP.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setMessage("Le cachet importé doit peser 5 Mo maximum.");
      event.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImportedStamp(reader.result);
        setImportedStampName(file.name);
        setMessage("Cachet importé. Vous pouvez l’exporter sans le transmettre au serveur.");
      }
    };
    reader.onerror = () => setMessage("Impossible de lire ce fichier.");
    reader.readAsDataURL(file);
  }

  async function saveToLibrary() {
    if (!svgRef.current) return;
    const source = new XMLSerializer().serializeToString(svgRef.current);
    const url = URL.createObjectURL(new Blob([source], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const image = new Image(); image.src = url; await image.decode();
      const canvas = document.createElement("canvas"); canvas.width = 1200; canvas.height = 900;
      const context = canvas.getContext("2d"); if (!context) throw new Error("Canvas indisponible");
      context.drawImage(image, 0, 0, 1200, 900);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("PNG impossible")), "image/png"));
      const formData = new FormData();
      formData.set("organizationId", organizationId);
      formData.set("name", organization.trim() || "Cachet sans nom");
      formData.set("file", new File([png], `${stampName}.png`, { type: "image/png" }));
      const result = await saveStampAssetAction(formData);
      setMessage(result.success ?? result.error ?? "Enregistrement terminé.");
      if (result.success) router.refresh();
    } catch { setMessage("Impossible de préparer le cachet pour la bibliothèque."); }
    finally { URL.revokeObjectURL(url); }
  }

  function downloadSvg() {
    if (!svgRef.current) return;
    const source = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${stampName}.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
    setMessage("Fichier SVG exporté.");
  }

  async function downloadPng() {
    if (!svgRef.current) return;
    const source = new XMLSerializer().serializeToString(svgRef.current);
    const blob = new Blob([source], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1200;
      canvas.height = 900;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas indisponible");
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Export PNG impossible")), "image/png"));
      const pngUrl = URL.createObjectURL(png);
      const anchor = document.createElement("a");
      anchor.href = pngUrl;
      anchor.download = `${stampName}.png`;
      anchor.click();
      URL.revokeObjectURL(pngUrl);
      setMessage("Fichier PNG haute résolution exporté.");
    } catch {
      setMessage("L’export PNG a échoué. Essayez l’export SVG.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function archiveStamp(stampId: string) {
    if (archivingId || !window.confirm("Archiver ce cachet ? Il sera retiré de la bibliothèque active, sans supprimer le fichier historique.")) return;
    setArchivingId(stampId);
    const formData = new FormData();
    formData.set("organizationId", organizationId);
    formData.set("stampId", stampId);
    try {
      const result = await archiveStampAssetAction(formData);
      setMessage(result.success ?? result.error ?? "Archivage terminé.");
      if (result.success) router.refresh();
    } catch {
      setMessage("L’archivage a échoué. Réessayez.");
    } finally {
      setArchivingId(null);
    }
  }

  const circle = shape === "circle";
  const oval = shape === "oval";
  return (
    <div className={styles.studio}>
      <section className={styles.advancedDesigner} aria-label="Atelier avancé de création de cachets">
        <div className={styles.advancedDesignerHeader}>
          <span className={styles.kicker}>ATELIER AVANCÉ</span>
          <h2>{editingStamp ? `Modifier une copie de « ${editingStamp.name} »` : "Composer librement votre cachet"}</h2>
          <p>Ajoutez des cadres, textes droits ou courbés, ornements et images. Déplacez les éléments, gérez les calques et exportez un modèle modifiable.</p>
          {editingStamp ? <button type="button" className={styles.secondaryButton} onClick={() => setEditingStamp(null)}>Quitter la modification et créer un nouveau cachet</button> : null}
        </div>
        <StampDesigner
          organizationName={organizationName}
          draftKey={editingStamp ? `pactora:stamp-edit:${organizationId}:${editingStamp.id}` : `pactora:stamp-draft:${organizationId}`}
          key={editingStamp?.id ?? "new-stamp"}
          initialDesign={editingStamp?.design ?? null}
          onSaveToLibrary={saveDesignerToLibrary}
        />
      </section>
      <section className={styles.editor} aria-label="Paramètres du cachet">
        <div className={styles.editorHeader}>
          <div><span className={styles.kicker}>CONFIGURATION</span><h2>Votre cachet</h2></div>
          <span className={styles.step}>01 / 02</span>
        </div>
        <label className={styles.field}>Nom de l’organisation
          <input value={organization} maxLength={48} onChange={(event) => setOrganization(event.target.value)} />
        </label>
        <label className={styles.field}>Texte principal
          <input value={topLine} maxLength={42} onChange={(event) => setTopLine(event.target.value)} />
        </label>
        <label className={styles.field}>Texte secondaire
          <input value={bottomLine} maxLength={42} onChange={(event) => setBottomLine(event.target.value)} />
        </label>
        <label className={styles.field}>Mention complémentaire
          <input value={reference} maxLength={36} onChange={(event) => setReference(event.target.value)} />
        </label>
        <div className={styles.field}>
          <label htmlFor="stamp-template-preset">Bibliothèque de modèles · {stampTemplatePresets.length} modèles</label>
          <select id="stamp-template-preset" value={presetId} onChange={(event) => setPresetId(event.target.value)}>
            {stampTemplatePresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </select>
          <button type="button" onClick={() => {
            const preset = stampTemplatePresets.find((item) => item.id === presetId);
            if (!preset) return;
            setShape(preset.shape);
            setColor(preset.color);
            setTopLine(preset.topLine);
            setCenterText(preset.centerText);
            setBottomLine(preset.bottomLine);
            setMessage(`Modèle « ${preset.name} » appliqué. Vous pouvez maintenant le personnaliser.`);
          }}>Appliquer le modèle sélectionné</button>
        </div>
        <div className={styles.field}>
          <span>Modèles rapides</span>
          <div className={styles.segmented}>
            <button type="button" onClick={() => { setShape("rectangle"); setTopLine("APPROUVÉ"); setBottomLine("BON POUR ACCORD"); setReference("VALIDÉ"); setColor("green"); setCenterText("✓"); }}>Approuvé</button>
            <button type="button" onClick={() => { setShape("rectangle"); setTopLine("PAYÉ"); setBottomLine("RÈGLEMENT REÇU"); setReference("ACQUITTÉ"); setColor("navy"); setCenterText("✓"); }}>Payé</button>
            <button type="button" onClick={() => { setShape("circle"); setTopLine("COPIE"); setBottomLine("CONFORME"); setReference("ORIGINAL"); setColor("navy"); setCenterText("C"); }}>Copie</button>
            <button type="button" onClick={() => { setShape("oval"); setTopLine("CONFIDENTIEL"); setBottomLine("USAGE RESTREINT"); setReference("PRIVÉ"); setColor("red"); setCenterText("!"); }}>Confidentiel</button>
          </div>
        </div>
        <div className={styles.field}>
          <span>Forme du cachet</span>
          <div className={styles.segmented}>
            <button type="button" aria-pressed={circle} className={circle ? styles.selected : ""} onClick={() => setShape("circle")}>Cercle</button>
            <button type="button" aria-pressed={oval} className={oval ? styles.selected : ""} onClick={() => setShape("oval")}>Ovale</button>
            <button type="button" aria-pressed={shape === "rectangle"} className={shape === "rectangle" ? styles.selected : ""} onClick={() => setShape("rectangle")}>Rectangle</button>
          </div>
        </div>
        <label className={styles.field}>Texte central<input value={centerText} maxLength={24} onChange={(event) => setCenterText(event.target.value)} placeholder="Ex. OFFICIEL" /></label>
        <label className={styles.field}>Typographie<select value={fontFamily} onChange={(event) => setFontFamily(event.target.value as StampFont)}><option value="Arial, sans-serif">Sans-serif moderne</option><option value="Georgia, serif">Sérif classique</option><option value="Courier New, monospace">Machine à écrire</option><option value="Trebuchet MS, sans-serif">Humaniste</option></select></label>
        <label className={styles.field}>Épaisseur du contour · {borderWeight}<input type="range" min="4" max="30" step="1" value={borderWeight} onChange={(event) => setBorderWeight(Number(event.target.value))} /></label>
        <label className={styles.field}>Opacité de l’encre · {Math.round(inkOpacity * 100)} %<input type="range" min="30" max="100" step="5" value={Math.round(inkOpacity * 100)} onChange={(event) => setInkOpacity(Number(event.target.value) / 100)} /></label>
        <div className={styles.field}>
          <span>Couleur d’encre</span>
          <div className={styles.swatches}>
            {(Object.keys(colors) as StampColor[]).map((name) => <button key={name} type="button" aria-label={name} aria-pressed={color === name} className={color === name ? styles.swatchSelected : styles.swatch} style={{ "--swatch": colors[name] } as CSSProperties} onClick={() => setColor(name)} />)}
          </div>
        </div>
        <div className={styles.field}>
          <label htmlFor="stamp-import">Importer un cachet existant</label>
          <input id="stamp-import" type="file" accept="image/png,image/jpeg,image/webp" onChange={importExistingStamp} />
          <small>PNG, JPEG ou WebP · 5 Mo maximum · import local</small>
          {importedStampName ? <div className={styles.logoFile}>{importedStampName}<button type="button" onClick={() => { setImportedStamp(null); setImportedStampName(""); }}>Revenir à la création</button></div> : null}
        </div>
        <div className={styles.field}>
          <label htmlFor="stamp-logo">Logo de l’organisation</label>
          <input id="stamp-logo" type="file" accept="image/png,image/jpeg,image/webp" onChange={importLogo} />
          <small>PNG, JPEG ou WebP · 2 Mo maximum · traitement local</small>
          {logoName ? <div className={styles.logoFile}>{logoName}<button type="button" onClick={() => { setLogo(null); setLogoName(""); }}>Retirer</button></div> : null}
        </div>
        {message ? <p className={styles.message} role="status">{message}</p> : null}
        <div className={styles.exportActions}>
          <button type="button" className={styles.primaryButton} onClick={saveToLibrary}>Enregistrer dans ma bibliothèque</button>
          <button type="button" className={styles.primaryButton} onClick={downloadPng}>Exporter en PNG</button>
          <button type="button" className={styles.secondaryButton} onClick={downloadSvg}>Exporter en SVG</button>
        </div>
        <p className={styles.disclaimer}>Ce cachet est un élément graphique. Sa création ne constitue ni une certification institutionnelle, ni une signature électronique, ni une preuve d’authenticité.</p>
      </section>
      <section className={styles.preview} aria-label="Aperçu du cachet">
        <div className={styles.previewHeader}><div><span className={styles.kicker}>APERÇU EN DIRECT</span><h2>Votre identité documentaire</h2></div><span className={styles.live}><i /> EN DIRECT</span></div>
        <div className={styles.canvas}>
          <svg ref={svgRef} className={styles.stamp} width="1200" height="900" viewBox="0 0 1200 900" role="img" aria-label={`Aperçu du cachet ${organization}`}>
            <defs>
              <path id="stamp-top-arc" d="M 250 450 A 350 350 0 0 1 950 450" />
              <path id="stamp-bottom-arc" d="M 950 450 A 350 350 0 0 1 250 450" />
            </defs>
            {importedStamp ? <image href={importedStamp} x="0" y="0" width="1200" height="900" preserveAspectRatio="xMidYMid meet"/> : <g opacity={inkOpacity} fontFamily={fontFamily}>{circle ? <>
              <circle cx="600" cy="450" r="340" fill="none" stroke={ink} strokeWidth={borderWeight}/>
              <circle cx="600" cy="450" r="300" fill="none" stroke={ink} strokeWidth={Math.max(2, borderWeight * 0.28)}/>
              <text fill={ink} fontSize="48" fontWeight="700" letterSpacing="5"><textPath href="#stamp-top-arc" startOffset="50%" textAnchor="middle">{organization.toUpperCase() || "VOTRE ORGANISATION"}</textPath></text>
              <text fill={ink} fontSize="32" fontWeight="600" letterSpacing="3"><textPath href="#stamp-bottom-arc" startOffset="50%" textAnchor="middle">{reference.toUpperCase() || " "}</textPath></text>
              <text x="600" y="330" fill={ink} fontSize="32" fontWeight="700" textAnchor="middle">{topLine.toUpperCase()}</text>
              {logo ? <image href={logo} x="515" y="355" width="170" height="135" preserveAspectRatio="xMidYMid meet"/> : <text x="600" y="470" fill={ink} fontSize="58" fontWeight="800" textAnchor="middle">{centerText.toUpperCase()}</text>}
              <text x="600" y="570" fill={ink} fontSize="27" fontWeight="600" textAnchor="middle">{bottomLine.toUpperCase()}</text>

            </> : oval ? <>
              <ellipse cx="600" cy="450" rx="490" ry="280" fill="none" stroke={ink} strokeWidth={borderWeight}/>
              <ellipse cx="600" cy="450" rx="455" ry="245" fill="none" stroke={ink} strokeWidth={Math.max(2, borderWeight * 0.28)}/>
              <text x="600" y="365" fill={ink} fontSize="48" fontWeight="800" textAnchor="middle">{organization.toUpperCase() || "VOTRE ORGANISATION"}</text>
              <path d="M210 395h780" stroke={ink} strokeWidth={Math.max(2, borderWeight * 0.28)}/>
              {logo ? <image href={logo} x="515" y="410" width="170" height="125" preserveAspectRatio="xMidYMid meet"/> : <text x="600" y="500" fill={ink} fontSize="58" fontWeight="800" textAnchor="middle">{centerText.toUpperCase()}</text>}
              <text x="600" y="570" fill={ink} fontSize="35" fontWeight="700" textAnchor="middle">{topLine.toUpperCase()}</text>
              <text x="600" y="615" fill={ink} fontSize="24" fontWeight="600" textAnchor="middle">{bottomLine.toUpperCase()} · {reference.toUpperCase()}</text>
            </> : <>
              <rect x="125" y="260" width="950" height="380" rx="22" fill="none" stroke={ink} strokeWidth={borderWeight}/>
              <rect x="155" y="290" width="890" height="320" rx="12" fill="none" stroke={ink} strokeWidth={Math.max(2, borderWeight * 0.28)}/>
              <text x="600" y="365" fill={ink} fontSize="48" fontWeight="800" textAnchor="middle">{organization.toUpperCase() || "VOTRE ORGANISATION"}</text>
              <path d="M245 395h710" stroke={ink} strokeWidth="5"/>
              {logo ? <image href={logo} x="515" y="410" width="170" height="125" preserveAspectRatio="xMidYMid meet"/> : <text x="600" y="500" fill={ink} fontSize="58" fontWeight="800" textAnchor="middle">{centerText.toUpperCase()}</text> }
              <text x="600" y="570" fill={ink} fontSize="38" fontWeight="700" textAnchor="middle">{topLine.toUpperCase()}</text>
              <text x="600" y="615" fill={ink} fontSize="24" fontWeight="600" textAnchor="middle">{bottomLine.toUpperCase()} · {reference.toUpperCase()}</text>
            </>}</g>}
          </svg>
        </div>
        <div className={styles.previewFoot}><span>Fond transparent</span><span>Format vectoriel · 1200 × 900</span><span>Usage documentaire</span></div>
      </section>
      <section className={styles.library} aria-label="Bibliothèque privée de cachets">
        <div className={styles.previewHeader}><div><span className={styles.kicker}>ESPACE ORGANISATION</span><h2>Ma bibliothèque</h2></div><span className={styles.step}>{savedStamps.length} / 50</span></div>
        {savedStamps.length ? <div className={styles.libraryGrid}>{savedStamps.map((stamp) => <article className={styles.libraryItem} key={stamp.id}><img src={stamp.url} alt={stamp.name} /><div><strong>{stamp.name}</strong><small>{stamp.design ? "Modèle natif modifiable" : "Image importée · non éditable en éléments"}</small>{stamp.design ? <button type="button" className={styles.archiveButton} onClick={() => { setEditingStamp({ id: stamp.id, name: stamp.name, design: stamp.design! }); setMessage(`Copie de « ${stamp.name} » ouverte dans l’atelier.`); }}>Dupliquer et modifier</button> : null}<button type="button" className={styles.archiveButton} disabled={archivingId !== null} onClick={() => archiveStamp(stamp.id)}>{archivingId === stamp.id ? "Archivage…" : "Archiver"}</button></div></article>)}</div> : <p className={styles.emptyLibrary}>Aucun cachet enregistré. Créez un cachet puis enregistrez-le ici.</p>}
      </section>

      <section className={styles.applyPanel} aria-label="Application d’un cachet sur un PDF">
        <div className={styles.previewHeader}>
          <div><span className={styles.kicker}>PRODUCTION DOCUMENTAIRE</span><h2>Apposer sur un PDF</h2></div>
          <div className={styles.pdfPageControls}>
            <Link className={styles.secondaryButton} href={`/app/${organizationId}/files#document-upload`}>Importer un PDF</Link>
            <span className={styles.step}>NOUVELLE VERSION</span>
          </div>
        </div>
        <form action={uploadAction} className={styles.applyForm} encType="multipart/form-data">
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="documentType" value="other" />
          <div className={styles.pdfEditorControls}>
            <label className={styles.field}>Nom du PDF
              <input name="title" required minLength={1} maxLength={200} placeholder="Ex. Facture à cacheter" />
            </label>
            <label className={styles.field}>Choisir un PDF à importer
              <input name="file" type="file" accept="application/pdf,.pdf" required />
            </label>
            <button type="submit" className={styles.secondaryButton} disabled={uploadPending}>
              {uploadPending ? "Importation sécurisée…" : "Importer le PDF dans le coffre"}
            </button>
          </div>
          {uploadState.error ? <p className={styles.message} role="alert">{uploadState.error}</p> : null}
          {uploadState.success ? <p className={styles.message} role="status">{uploadState.success} Sélectionnez ensuite le PDF dans la liste ci-dessous.</p> : null}
        </form>
        {pdfDocuments.length && savedStamps.length ? (
          <form action={applyAction} className={styles.applyForm}>
            <input type="hidden" name="organizationId" value={organizationId} />
            <PdfStampPlacementEditor organizationId={organizationId} documents={pdfDocuments} stamps={savedStamps} />
            <p className={styles.disclaimer}>Les coordonnées et dimensions sont normalisées de 0 à 1, depuis le coin supérieur gauche de la page affichée. Le PDF source reste intact ; Pactora crée une nouvelle version avec empreinte SHA-256. Cette opération ajoute un cachet graphique, pas une signature électronique ni une certification.</p>
            {applyState.error ? <p className={styles.message} role="alert">{applyState.error}</p> : null}
            {applyState.success ? <p className={styles.message} role="status">{applyState.success}</p> : null}
            <button type="submit" className={styles.primaryButton} disabled={applyPending}>{applyPending ? "Traitement du PDF…" : "Appliquer le cachet et créer une version"}</button>
          </form>
        ) : <p className={styles.emptyLibrary}>{!savedStamps.length ? "Enregistrez d’abord un cachet PNG dans votre bibliothèque." : "Aucune version PDF active n’est disponible dans le coffre documentaire."}</p>}
      </section>
    </div>
  );
}
