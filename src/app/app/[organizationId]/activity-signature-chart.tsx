"use client";

import { useId, useMemo, useState } from "react";
import { buildChartGeometry, type ChartKind } from "@/lib/chart-geometry";
import styles from "./activity-signature-chart.module.css";

type ActivityMonth = { key: string; label: string; count: number };
type ChartTheme = "brand" | "mono" | "warm";

const chartKinds: Array<{ value: ChartKind; label: string }> = [
  { value: "line", label: "Courbe" },
  { value: "area", label: "Aire" },
  { value: "bar", label: "Barres" },
  { value: "step", label: "Paliers" },
];

const chartThemes: Array<{ value: ChartTheme; label: string }> = [
  { value: "brand", label: "Signature" },
  { value: "mono", label: "Monochrome" },
  { value: "warm", label: "Chaleureux" },
];

function formatCount(value: number) {
  return new Intl.NumberFormat("fr-FR").format(value);
}

export function ActivitySignatureChart({ months, total }: { months: ActivityMonth[]; total: number }) {
  const gradientId = useId().replaceAll(":", "");
  const [kind, setKind] = useState<ChartKind>("area");
  const [theme, setTheme] = useState<ChartTheme>("brand");
  const geometry = useMemo(
    () => buildChartGeometry(months.map((month) => ({ ...month, value: month.count })), kind),
    [months, kind],
  );

  return (
    <div className={`${styles.chart} ${styles[theme]}`}>
      <div className={styles.toolbar}>
        <div className={styles.legend}><i aria-hidden="true" /> Documents créés par mois</div>
        <div className={styles.controls}>
          <div className={styles.segment} role="group" aria-label="Type de graphique">
            {chartKinds.map((option) => (
              <button key={option.value} type="button" aria-pressed={kind === option.value} onClick={() => setKind(option.value)}>{option.label}</button>
            ))}
          </div>
          <label className={styles.themeSelect}>Style
            <select value={theme} onChange={(event) => setTheme(event.target.value as ChartTheme)}>
              {chartThemes.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>
      </div>
      {total === 0 ? (
        <div className={styles.empty}>
          <span aria-hidden="true">↗</span>
          <strong>Votre première activité dessinera ce graphique.</strong>
          <p>Créez un devis ou une facture : les données apparaîtront ici automatiquement.</p>
        </div>
      ) : (
        <>
          <div className={styles.plot}>
            <div className={styles.axis} aria-hidden="true">
              <span>{formatCount(Math.max(1, ...months.map((month) => month.count)))}</span>
              <span>{formatCount(Math.round(Math.max(1, ...months.map((month) => month.count)) / 2))}</span>
              <span>0</span>
            </div>
            <svg className={styles.svg} viewBox="0 0 640 190" role="img" aria-label={months.map((month) => `${month.label} : ${month.count} document(s)`).join(", ")}>
              <defs>
                <linearGradient id={`${gradientId}-area`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-start)" stopOpacity=".24" />
                  <stop offset="100%" stopColor="var(--chart-end)" stopOpacity=".015" />
                </linearGradient>
                <linearGradient id={`${gradientId}-line`} x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="var(--chart-start)" />
                  <stop offset="100%" stopColor="var(--chart-end)" />
                </linearGradient>
              </defs>
              {geometry.gridLines.map((y) => <line key={y} x1="42" x2="622" y1={y} y2={y} className={styles.grid} />)}
              {kind === "area" && <path d={geometry.areaPath} fill={`url(#${gradientId}-area)`} />}
              {kind === "bar" && geometry.bars.map((bar) => <rect key={bar.key} x={bar.x} y={bar.y} width={bar.width} height={bar.height} rx="5" className={styles.bar} fill={`url(#${gradientId}-line)`} />)}
              {(kind === "line" || kind === "area" || kind === "step") && <path d={geometry.linePath} fill="none" stroke={`url(#${gradientId}-line)`} strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />}
              {geometry.points.map((point) => (
                <g key={point.key}>
                  {kind !== "bar" && <circle cx={point.x} cy={point.y} r="8" className={styles.halo} />}
                  {kind !== "bar" && <circle cx={point.x} cy={point.y} r="3.5" className={styles.point} />}
                  <title>{`${point.label} : ${point.value}`}</title>
                </g>
              ))}
            </svg>
          </div>
          <div className={styles.months}>
            {months.map((month) => <div key={month.key}><strong>{formatCount(month.count)}</strong><span>{month.label}</span></div>)}
          </div>
          <details className={styles.dataDisclosure}>
            <summary>Afficher les données du graphique</summary>
            <div className={styles.dataTableWrap}>
              <table className={styles.dataTable}>
                <caption>Nombre de documents créés par mois</caption>
                <thead><tr><th scope="col">Mois</th><th scope="col">Documents créés</th></tr></thead>
                <tbody>
                  {months.map((month) => <tr key={month.key}><th scope="row">{month.label}</th><td>{formatCount(month.count)}</td></tr>)}
                </tbody>
                <tfoot><tr><th scope="row">Total sur la période</th><td>{formatCount(total)}</td></tr></tfoot>
              </table>
            </div>
          </details>
        </>
      )}
      <div className={styles.footnote}><span>DONNÉES DE VOTRE ESPACE</span><span>{formatCount(total)} document(s) · 6 mois</span></div>
    </div>
  );
}
