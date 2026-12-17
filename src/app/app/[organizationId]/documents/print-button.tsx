"use client";

export function PrintDocumentButton() {
  return <button className="quiet-button print-button" type="button" onClick={() => {
    document.body.classList.add("pactora-printing");
    window.addEventListener("afterprint", () => document.body.classList.remove("pactora-printing"), { once: true });
    window.print();
  }}>Imprimer / PDF ↗</button>;
}
