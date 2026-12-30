"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./document-output-center.module.css";

type OutputFormat = "a4" | "a5" | "ticket58" | "ticket80";
type Props = {
  title: string;
  documentNumber?: string | null;
  formatLabel: string;
  description?: string;
  preview: ReactNode;
  defaultOutputFormat?: OutputFormat;
};

const OUTPUT_FORMATS: Record<OutputFormat, { label: string; page: string }> = {
  a4: { label: "A4 · 210 × 297 mm", page: "A4" },
  a5: { label: "A5 · 148 × 210 mm", page: "A5" },
  ticket58: { label: "Ticket thermique · 58 mm", page: "58mm 200mm" },
  ticket80: { label: "Ticket thermique · 80 mm", page: "80mm 200mm" },
};

export function DocumentOutputCenter({
  title,
  documentNumber,
  formatLabel,
  description,
  preview,
  defaultOutputFormat = "a4",
}: Props) {
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>(defaultOutputFormat);
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "Tab" && dialogRef.current) {
        const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])",
        ));
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) {
          event.preventDefault();
          items[items.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === items[items.length - 1]) {
          event.preventDefault();
          items[0].focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [open]);

  useEffect(() => {
    const afterPrint = () => {
      setPrinting(false);
      document.body.classList.remove("pactora-printing");
      document.getElementById("pactora-output-page-size")?.remove();
    };
    window.addEventListener("afterprint", afterPrint);
    return () => window.removeEventListener("afterprint", afterPrint);
  }, []);

  function printDocument() {
    setPrinting(true);
    document.body.classList.add("pactora-printing");

    window.requestAnimationFrame(() => {
      const page = dialogRef.current?.querySelector<HTMLElement>(".outputPrintPage");
      const thermal = outputFormat === "ticket58" || outputFormat === "ticket80";
      let pageSize = OUTPUT_FORMATS[outputFormat].page;
      let margin = "10mm";
      if (thermal) {
        const widthMm = outputFormat === "ticket58" ? 58 : 80;
        // scrollHeight measures the complete receipt, not the animated viewport window.
        const measuredHeightPx = page
          ? Math.max(page.scrollHeight, page.getBoundingClientRect().height)
          : 240;
        const measuredHeightMm = Math.ceil(measuredHeightPx * 25.4 / 96) + 4;
        pageSize = `${widthMm}mm ${Math.max(60, measuredHeightMm)}mm`;
        margin = "2mm";
      }
      let pageStyle = document.getElementById("pactora-output-page-size") as HTMLStyleElement | null;
      if (!pageStyle) {
        pageStyle = document.createElement("style");
        pageStyle.id = "pactora-output-page-size";
        document.head.appendChild(pageStyle);
      }
      // Keep a single authoritative @page rule; a later inline rule used to override
      // the measured thermal height with a fixed 200mm page.
      pageStyle.textContent = `@media print { @page { size: ${pageSize}; margin: ${margin}; } }`;
      window.requestAnimationFrame(() => window.print());
    });
  }

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setOpen(true)}>
        Ouvrir le centre de sortie <span aria-hidden="true">↗</span>
      </button>
      {open && (
        <div className={styles.overlay}>
          <button type="button" className={styles.backdrop} aria-label="Fermer le centre de sortie" onClick={() => setOpen(false)} />
          <section ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="pactora-output-title" tabIndex={-1}>
            <header className={styles.header}>
              <div>
                <span className={styles.eyebrow}>PACTORA · DOCUMENT OUTPUT</span>
                <h2 id="pactora-output-title">Centre de sortie</h2>
                <p>{description || "Préparez votre document avant sa sortie papier ou numérique."}</p>
              </div>
              <button ref={closeRef} type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Fermer">×</button>
            </header>
            <div className={styles.body}>
              <div className={styles.machine} aria-label="Prévisualisation de l’imprimante virtuelle">
                <div className={styles.machineHead}><span /><span /><span /><strong>PACTORA PRINT</strong><i /></div>
                <div className={styles.slot} />
                <div className={styles.paperWindow}><div className={`${styles.paper} outputPrintPage`} style={{ "--pactora-output-width": outputFormat === "ticket58" ? "54mm" : outputFormat === "ticket80" ? "76mm" : outputFormat === "a5" ? "128mm" : "190mm" } as React.CSSProperties}>{preview}</div></div>
                <div className={styles.machineFoot}><span className={styles.led} /><span>{printing ? "Transmission au système d’impression" : "Document prêt"}</span><b>{OUTPUT_FORMATS[outputFormat].label}</b></div>
              </div>
              <aside className={styles.details}>
                <div className={styles.status}><span className={styles.led} /><div><strong>Rendu prêt</strong><small>L’aperçu reprend le document transmis par le module.</small></div></div>
                <dl>
                  <div><dt>Document</dt><dd>{title}</dd></div>
                  <div><dt>Référence</dt><dd>{documentNumber || "—"}</dd></div>
                  <div><dt>Support initial</dt><dd>{formatLabel}</dd></div>
                </dl>
                <label className={styles.formatPicker}>
                  Format de sortie
                  <select value={outputFormat} onChange={(event) => setOutputFormat(event.target.value as OutputFormat)}>
                    <option value="a4">A4 · 210 × 297 mm</option>
                    <option value="a5">A5 · 148 × 210 mm</option>
                    <option value="ticket58">Ticket thermique · 58 mm</option>
                    <option value="ticket80">Ticket thermique · 80 mm</option>
                  </select>
                </label>
                <div className={styles.actions}>
                  <button type="button" className={styles.primary} onClick={printDocument} disabled={printing}>
                    {printing ? "Dialogue d’impression ouvert…" : "Imprimer / Enregistrer en PDF"}
                  </button>
                  <button type="button" className={styles.secondary} onClick={() => setOpen(false)}>Retour au document</button>
                </div>
                <p className={styles.note}>Format sélectionné : {OUTPUT_FORMATS[outputFormat].label}. Le navigateur ou le système d’exploitation prend en charge le choix de l’imprimante et l’enregistrement PDF.</p>
              </aside>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
