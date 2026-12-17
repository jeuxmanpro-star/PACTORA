"use client";

import { useEffect, useState } from "react";

type PrintFormat = "a4" | "thermal-80" | "thermal-58";

const printFormats: Array<{ value: PrintFormat; label: string }> = [
  { value: "a4", label: "A4 · PDF" },
  { value: "thermal-80", label: "Ticket · 80 mm" },
  { value: "thermal-58", label: "Ticket · 58 mm" },
];

export function PrintDocumentButton() {
  const [format, setFormat] = useState<PrintFormat>("a4");

  useEffect(() => {
    const clearPrintFormat = () => {
      delete document.documentElement.dataset.printFormat;
    };
    window.addEventListener("afterprint", clearPrintFormat);
    return () => window.removeEventListener("afterprint", clearPrintFormat);
  }, []);

  function printDocument() {
    document.documentElement.dataset.printFormat = format;
    window.print();
  }

  return (
    <div className="document-print-controls">
      <label className="document-print-format">
        <span className="sr-only">Format d’impression</span>
        <select value={format} onChange={(event) => setFormat(event.target.value as PrintFormat)}>
          {printFormats.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
        </select>
      </label>
      <button className="quiet-button print-button" type="button" onClick={printDocument}>
        Imprimer <span aria-hidden="true">↗</span>
      </button>
    </div>
  );
}
