"use client";

export function ReceiptPrintButton() {
  return <button className="receipt-print-button" type="button" onClick={() => window.print()}>
    Imprimer / Enregistrer en PDF
  </button>;
}
