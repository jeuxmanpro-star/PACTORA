"use client";

import styles from "./receipt.module.css";

export function ReceiptPrintButton() {
  return <button className={styles.receiptPrintButton} type="button" onClick={() => window.print()}>
    Imprimer / Enregistrer en PDF
  </button>;
}
