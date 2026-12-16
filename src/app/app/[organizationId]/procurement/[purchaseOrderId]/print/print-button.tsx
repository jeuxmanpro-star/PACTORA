"use client";

export function PurchaseOrderPrintButton() {
  return <button className="quiet-button" type="button" onClick={() => window.print()}>Imprimer / Enregistrer en PDF ↗</button>;
}
