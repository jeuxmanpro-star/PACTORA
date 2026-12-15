"use client";

import styles from "./signature-proof.module.css";

export function PrintProofButton() {
  return <button className={styles.printButton} type="button" onClick={() => window.print()}>
    Imprimer / enregistrer en PDF
  </button>;
}
