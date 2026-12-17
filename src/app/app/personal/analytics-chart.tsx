"use client";

import { useMemo, useState } from "react";

export type PersonalAnalyticsDatum = { label: string; value: number; color?: string };
export type PersonalAnalyticsSeries = {
  lifecycle: PersonalAnalyticsDatum[];
  categories: PersonalAnalyticsDatum[];
  expiry: PersonalAnalyticsDatum[];
  folders: PersonalAnalyticsDatum[];
  tags: PersonalAnalyticsDatum[];
  timeline: PersonalAnalyticsDatum[];
};

const palette = ["#7657c8", "#c18b45", "#54866f", "#a85f58", "#65758b", "#a18b62", "#8274a8", "#6d897e"];
const chartLabels: Record<keyof PersonalAnalyticsSeries, string> = {
  lifecycle: "Cycle de vie",
  categories: "Catégories",
  expiry: "Échéances",
  folders: "Dossiers",
  tags: "Étiquettes",
  timeline: "Ajouts dans le temps",
};

export function PersonalVaultAnalyticsChart({ series }: { series: PersonalAnalyticsSeries }) {
  const [dataset, setDataset] = useState<keyof PersonalAnalyticsSeries>("lifecycle");
  const [style, setStyle] = useState<"bar" | "line" | "donut">("bar");
  const data = useMemo(() => series[dataset].map((item, index) => ({
    ...item, color: item.color ?? palette[index % palette.length],
  })), [series, dataset]);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const max = Math.max(1, ...data.map((item) => item.value));
  const gradient = data.reduce<{ css: string; cursor: number }>((acc, item) => {
    const portion = total ? (item.value / total) * 100 : 0;
    const next = acc.cursor + portion;
    acc.css += `${item.color} ${acc.cursor}% ${next}%${data.indexOf(item) === data.length - 1 ? "" : ", "}`;
    acc.cursor = next;
    return acc;
  }, { css: "", cursor: 0 }).css;
  const points = data.map((item, index) => ({
    x: data.length < 2 ? 50 : 8 + (index / (data.length - 1)) * 84,
    y: 88 - (item.value / max) * 70,
  }));
  const linePath = points.map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`).join(" ");

  return (
    <section className="personal-analytics-chart" aria-label="Visualisation des statistiques du coffre">
      <div className="personal-analytics-chart-controls">
        <label><span>Indicateur</span><select value={dataset} onChange={(event) => setDataset(event.target.value as keyof PersonalAnalyticsSeries)}>
          {(Object.keys(chartLabels) as Array<keyof PersonalAnalyticsSeries>).map((key) => <option value={key} key={key}>{chartLabels[key]}</option>)}
        </select></label>
        <div className="personal-analytics-style" role="group" aria-label="Style du graphique">
          <button type="button" aria-pressed={style === "bar"} onClick={() => setStyle("bar")}>Barres</button>
          <button type="button" aria-pressed={style === "line"} onClick={() => setStyle("line")}>Courbe</button>
          <button type="button" aria-pressed={style === "donut"} onClick={() => setStyle("donut")}>Anneau</button>
        </div>
      </div>
      <div className="personal-analytics-visual">
        {style === "bar" ? <div className="personal-analytics-bars" role="img" aria-label={`Graphique en barres : ${chartLabels[dataset]}`}>
          {data.map((item) => <div className="personal-analytics-bar-row" key={item.label}>
            <span title={item.label}>{item.label}</span>
            <div className="personal-analytics-bar-track"><i style={{ width: `${(item.value / max) * 100}%`, background: item.color }} /></div>
            <strong>{item.value}</strong>
          </div>)}
        </div> : null}
        {style === "line" ? <div className="personal-analytics-line-wrap">
          {data.length > 1 ? <svg viewBox="0 0 100 100" role="img" aria-label={`Courbe : ${chartLabels[dataset]}`} preserveAspectRatio="none">
            {[18, 41, 64, 88].map((y) => <line key={y} x1="5" x2="95" y1={y} y2={y} className="personal-analytics-gridline" />)}
            <path d={linePath} className="personal-analytics-line" />
            {points.map((point, index) => <circle key={data[index].label} cx={point.x} cy={point.y} r="2.1" className="personal-analytics-point" />)}
          </svg> : <p className="personal-analytics-empty">Il faut au moins deux périodes pour tracer une courbe.</p>}
          <div className="personal-analytics-line-labels">{data.map((item) => <span key={item.label}>{item.label}</span>)}</div>
        </div> : null}
        {style === "donut" ? <div className="personal-analytics-donut-layout">
          <div className="personal-analytics-donut" style={{ background: total ? `conic-gradient(${gradient})` : "var(--workspace-line)" }} role="img" aria-label={`Répartition de ${total} éléments`}>
            <div><strong>{total}</strong><span>Total</span></div>
          </div>
          <ul className="personal-analytics-legend">{data.map((item) => <li key={item.label}><i style={{ background: item.color }} /><span>{item.label}</span><strong>{item.value}</strong></li>)}</ul>
        </div> : null}
      </div>
      <p className="personal-analytics-chart-note">Données calculées à partir des documents accessibles dans votre coffre. Aucun montant ni statut n’est estimé.</p>
    </section>
  );
}
