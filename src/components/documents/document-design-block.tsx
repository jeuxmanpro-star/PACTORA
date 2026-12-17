import type { DocumentDesignBlock } from "@/lib/document-design";
import styles from "./document-design-block.module.css";

type MiniChart = { labels: string[]; values: number[] };

function parseRows(content: string) {
  return content.split(/\r?\n/).filter((line) => line.trim()).slice(0, 30).map((line) => line.split("|").slice(0, 8).map((cell) => cell.trim()));
}

function parseMiniChart(content: string): MiniChart | null {
  try {
    const value = JSON.parse(content) as { labels?: unknown; values?: unknown };
    if (!Array.isArray(value.labels) || !Array.isArray(value.values) || value.labels.length === 0 || value.labels.length > 12 || value.labels.length !== value.values.length) return null;
    const labels = value.labels.filter((label): label is string => typeof label === "string").map((label) => label.trim().slice(0, 32));
    const values = value.values.filter((item): item is number => typeof item === "number" && Number.isFinite(item) && item >= 0 && item <= 1_000_000_000_000);
    if (labels.length !== value.labels.length || values.length !== value.values.length) return null;
    return { labels, values };
  } catch {
    return null;
  }
}

export function DocumentDesignBlockView({ block }: { block: DocumentDesignBlock }) {
  if (!block.enabled) return null;
  const title = block.title.trim();
  if (block.kind === "divider") return <section className={styles.block}><hr className={styles.divider}/></section>;
  if (block.kind === "heading") return <section className={styles.block}><h2 className={styles.heading}>{title || block.content}</h2></section>;
  if (block.kind === "table") {
    const rows = parseRows(block.content);
    return <section className={styles.block}>{title ? <h3>{title}</h3> : null}{rows.length ? <table className={styles.table}><tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => rowIndex === 0 ? <th key={cellIndex}>{cell}</th> : <td key={cellIndex}>{cell}</td>)}</tr>)}</tbody></table> : <p className={styles.muted}>Ajoutez des lignes séparées par des barres verticales.</p>}</section>;
  }
  if (block.kind === "signature") return <section className={styles.block}><div className={styles.signature}><strong>{title || "Signature"}</strong><span>{block.content || "Nom et qualité du signataire"}</span><i/><small>Signature et date</small></div></section>;
  if (block.kind === "stamp") return <section className={styles.block}><div className={styles.stamp}><span>{title || "CACHET"}</span><strong>{block.content || "VISA / APPROUVÉ"}</strong><small>EMPLACEMENT DU CACHET</small></div></section>;
  if (block.kind === "terms") return <section className={styles.block}>{title ? <h3>{title}</h3> : null}<div className={styles.terms}>{block.content.split(/\r?\n/).filter(Boolean).slice(0, 20).map((line, index) => <p key={index}><span>{index + 1}.</span>{line}</p>)}</div></section>;
  if (block.kind === "timeline") return <section className={styles.block}>{title ? <h3>{title}</h3> : null}<ol className={styles.timeline}>{block.content.split(/\r?\n/).filter(Boolean).slice(0, 20).map((line, index) => { const [date, event, detail] = line.split("|").map((part) => part.trim()); return <li key={index}><time>{date || "Étape"}</time><strong>{event || line}</strong>{detail ? <span>{detail}</span> : null}</li>; })}</ol></section>;
  if (block.kind === "chart") {
    const chart = parseMiniChart(block.content);
    if (!chart) return <section className={styles.block}><h3>{title || "Graphique intégré"}</h3><p className={styles.muted}>Configuration invalide. Format attendu : JSON avec labels et valeurs numériques.</p></section>;
    const max = Math.max(1, ...chart.values);
    return <section className={styles.block}>{title ? <h3>{title}</h3> : null}<div className={styles.miniChart}>{chart.labels.map((label, index) => <div className={styles.miniBar} key={label}><span>{label}</span><div><i style={{ width: `${(chart.values[index] / max) * 100}%` }}/></div><strong>{chart.values[index].toLocaleString("fr-FR")}</strong></div>)}</div></section>;
  }
  if (block.kind === "image") return <section className={styles.block}><div className={styles.mediaPlaceholder}><strong>{title || "Illustration"}</strong><span>Emplacement média · associez une image depuis la bibliothèque documentaire.</span>{block.content ? <small>{block.content}</small> : null}</div></section>;
  if (block.kind === "qr") return <section className={styles.block}><div className={styles.codePlaceholder}><strong>QR · vérification ou lien</strong><span>{block.content || "Ajoutez une URL ou une référence à encoder."}</span><small>Le générateur QR et la liaison à la vérification seront activés avec le service de médias.</small></div></section>;
  if (block.kind === "barcode") return <section className={styles.block}><div className={styles.codePlaceholder}><strong>Code-barres · référence</strong><span>{block.content || "Ajoutez une référence à encoder."}</span><small>Le rendu scannable sera activé avec le service de codes.</small></div></section>;
  return <section className={styles.block}>{title ? <h3>{title}</h3> : null}<p className={styles.paragraph}>{block.content}</p></section>;
}
