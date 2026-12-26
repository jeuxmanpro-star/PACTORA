"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./document-output-center.module.css";

type Props = {
  title: string;
  documentNumber?: string | null;
  formatLabel: string;
  description?: string;
  preview: ReactNode;
};

export function DocumentOutputCenter({ title, documentNumber, formatLabel, description, preview }: Props) {
  const [open, setOpen] = useState(false);
  const [printing, setPrinting] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { window.removeEventListener("keydown", onKeyDown); previous?.focus(); };
  }, [open]);

  useEffect(() => {
    const afterPrint = () => {
      setPrinting(false);
      document.body.classList.remove("pactora-printing");
    };
    window.addEventListener("afterprint", afterPrint);
    return () => window.removeEventListener("afterprint", afterPrint);
  }, []);

  function printDocument() {
    setPrinting(true);
    document.body.classList.add("pactora-printing");
    window.requestAnimationFrame(() => window.print());
  }

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setOpen(true)}>Ouvrir le centre de sortie <span aria-hidden="true">↗</span></button>
      {open && <div className={styles.overlay} role="presentation">
        <button type="button" className={styles.backdrop} aria-label="Fermer le centre de sortie" onClick={() => setOpen(false)} />
        <section ref={dialogRef} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="pactora-output-title" tabIndex={-1}>
          <header className={styles.header}>
            <div><span className={styles.eyebrow}>PACTORA · DOCUMENT OUTPUT</span><h2 id="pactora-output-title">Centre de sortie</h2><p>{description || "Préparez votre document avant sa sortie papier ou numérique."}</p></div>
            <button ref={closeRef} type="button" className={styles.close} onClick={() => setOpen(false)} aria-label="Fermer">×</button>
          </header>
          <div className={styles.body}>
            <div className={styles.machine} aria-label="Prévisualisation de l’imprimante virtuelle">
              <div className={styles.machineHead}><span/><span/><span/><strong>PACTORA PRINT</strong><i/></div>
              <div className={styles.slot}/>
              <div className={styles.paperWindow}><div className={styles.paper}>{preview}</div></div>
              <div className={styles.machineFoot}><span className={styles.led}/><span>{printing ? "Transmission au système d’impression" : "Document prêt"}</span><b>{formatLabel}</b></div>
            </div>
            <aside className={styles.details}>
              <div className={styles.status}><span className={styles.led}/><div><strong>Rendu prêt</strong><small>Le contenu affiché correspond à l’aperçu transmis par le module.</small></div></div>
              <dl><div><dt>Document</dt><dd>{title}</dd></div><div><dt>Référence</dt><dd>{documentNumber || "—"}</dd></div><div><dt>Support</dt><dd>{formatLabel}</dd></div></dl>
              <div className={styles.actions}>
                <button type="button" className={styles.primary} onClick={printDocument}>{printing ? "Dialogue d’impression ouvert…" : "Imprimer / Enregistrer en PDF"}</button>
                <button type="button" className={styles.secondary} onClick={() => setOpen(false)}>Retour au document</button>
              </div>
              <p className={styles.note}>La prévisualisation et l’animation sont natives à PACTORA. Le navigateur ou le système d’exploitation prend en charge le choix de l’imprimante et l’enregistrement PDF.</p>
            </aside>
          </div>
        </section>
      </div>}
    </>
  );
}
