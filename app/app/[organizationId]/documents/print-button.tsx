"use client";

export function PrintDocumentButton() {
  return <button className="quiet-button print-button" type="button" onClick={() => window.print()}>Imprimer / PDF ↗</button>;
}
