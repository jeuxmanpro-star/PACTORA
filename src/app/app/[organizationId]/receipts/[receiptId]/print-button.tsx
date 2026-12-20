"use client";

import { useState } from "react";
import styles from "./receipt.module.css";

type ReceiptPaperSize = "a4" | "58" | "80";

function prepareThermalPage(paper: HTMLElement, widthMm: number) {
  const millimetresPerCssPixel = 25.4 / 96;
  const bounds = paper.getBoundingClientRect();
  const measuredWidth = Math.round(bounds.width * millimetresPerCssPixel * 10) / 10;
  const measuredHeight = Math.ceil(bounds.height * millimetresPerCssPixel) + 2;
  const styleId = "pactora-receipt-print-page";
  let pageStyle = document.getElementById(styleId) as HTMLStyleElement | null;

  if (!pageStyle) {
    pageStyle = document.createElement("style");
    pageStyle.id = styleId;
    document.head.appendChild(pageStyle);
  }

  pageStyle.textContent = `@media print { @page { size: ${measuredWidth || widthMm}mm ${measuredHeight}mm; margin: 0; } }`;
}

export function ReceiptPrintButton() {
  const [paperSize, setPaperSize] = useState<ReceiptPaperSize>("a4");

  function printReceipt() {
    const paper = document.getElementById("payment-receipt-paper");
    if (!paper) return;

    const root = document.documentElement;
    const pageStyle = document.getElementById("pactora-receipt-print-page");

    if (paperSize === "a4") {
      root.removeAttribute("data-receipt-paper");
      pageStyle?.remove();
    } else {
      root.dataset.receiptPaper = paperSize;
      prepareThermalPage(paper, paperSize === "58" ? 48 : 72);
    }

    window.addEventListener("afterprint", () => {
      root.removeAttribute("data-receipt-paper");
      document.getElementById("pactora-receipt-print-page")?.remove();
    }, { once: true });

    window.print();
  }

  return <div className={styles.receiptPrintControls}>
    <label className={styles.receiptPaperSelectLabel}>
      <span>Format papier</span>
      <select
        className={styles.receiptPaperSelect}
        value={paperSize}
        onChange={event => setPaperSize(event.target.value as ReceiptPaperSize)}
      >
        <option value="a4">A4 · Document</option>
        <option value="58">58 mm · Thermique compact</option>
        <option value="80">80 mm · Thermique standard</option>
      </select>
    </label>
    <button className={styles.receiptPrintButton} type="button" onClick={printReceipt}>
      Imprimer le reçu
    </button>
  </div>;
}
