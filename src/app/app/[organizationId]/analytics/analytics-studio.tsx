"use client";

import { useMemo, useState } from "react";
import { formatMinorAmount } from "@/lib/money";

type Month = { key: string; label: string; revenue: number; expenses: number; documents: number; expenseCount: number };
type RecordItem = { number: string; date: string; amount: number; status: string; type?: string; description?: string };
type Props = { months: Month[]; currency: string; documents: RecordItem[]; expenses: RecordItem[] };

function money(value: number, currency: string) { return formatMinorAmount(BigInt(Math.round(value)), currency); }
function csvCell(value: string | number) { return '"' + String(value).replaceAll('"', '""') + '"'; }

export function AnalyticsStudio({ months, currency, documents, expenses }: Props) {
  const [period, setPeriod] = useState(12);
  const [chart, setChart] = useState<"area" | "bar">("area");
  const [series, setSeries] = useState<"both" | "revenue" | "expenses">("both");
  const visible = useMemo(() => months.slice(-period), [months, period]);
  const max = Math.max(1, ...visible.flatMap(m => [m.revenue, m.expenses]));
  const totalRevenue = visible.reduce((s, m) => s + m.revenue, 0);
  const totalExpenses = visible.reduce((s, m) => s + m.expenses, 0);
  const linePoints = (key: "revenue" | "expenses") => visible.map((m, i) => `${visible.length === 1 ? 50 : i / (visible.length - 1) * 100},${100 - (m[key] / max * 92)}`).join(" ");
  const exportCsv = () => {
    const rows = [["Période", "Ventes documentées", "Charges enregistrées", "Nombre de documents", "Nombre de dépenses"],
      ...visible.map(m => [m.key, m.revenue, m.expenses, m.documents, m.expenseCount])];
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a");
    link.href = url; link.download = "pactora-rapport-analytique.csv"; link.click(); URL.revokeObjectURL(url);
  };
  return <div className="analytics-studio">
    <section className="analytics-chart-panel">
      <div className="analytics-panel-head"><div><p className="eyebrow">ÉVOLUTION COMPARÉE</p><h2>Ventes et charges</h2><p>Montants enregistrés par mois · {currency}</p></div>
        <button type="button" className="analytics-export" onClick={exportCsv}>↓ Exporter CSV</button>
      </div>
      <div className="analytics-toolbar">
        <div className="analytics-segments" aria-label="Période">
          {[3, 6, 12].map(n => <button key={n} type="button" aria-pressed={period === n} className={period === n ? "is-selected" : ""} onClick={() => setPeriod(n)}>{n} mois</button>)}
        </div>
        <div className="analytics-segments" aria-label="Type de graphique">
          <button type="button" aria-pressed={chart === "area"} className={chart === "area" ? "is-selected" : ""} onClick={() => setChart("area")}>Courbes</button>
          <button type="button" aria-pressed={chart === "bar"} className={chart === "bar" ? "is-selected" : ""} onClick={() => setChart("bar")}>Histogramme</button>
        </div>
      </div>
      <div className="analytics-legend">
        <button type="button" className={series === "revenue" ? "is-muted" : ""} onClick={() => setSeries(series === "revenue" ? "both" : "revenue")}><i className="legend-revenue"/>Ventes</button>
        <button type="button" className={series === "expenses" ? "is-muted" : ""} onClick={() => setSeries(series === "expenses" ? "both" : "expenses")}><i className="legend-expenses"/>Charges</button>
      </div>
      <div className={"analytics-plot " + (chart === "bar" ? "is-bar" : "is-area")}>
        <div className="analytics-gridlines"><span/><span/><span/><span/></div>
        <div className="analytics-columns">{visible.map(m => <div className="analytics-month" key={m.key}>
          <div className="analytics-bars">
            {(series !== "expenses") && <div className="analytics-bar revenue-bar" style={{ height: Math.max(2, m.revenue / max * 100) + "%" }} title={"Ventes : " + money(m.revenue, currency)} />}
            {(series !== "revenue") && <div className="analytics-bar expense-bar" style={{ height: Math.max(2, m.expenses / max * 100) + "%" }} title={"Charges : " + money(m.expenses, currency)} />}
          </div><span>{m.label}</span>
        </div>)}</div>
      </div>
      <div className="analytics-chart-footer"><span>Total ventes : <strong>{money(totalRevenue, currency)}</strong></span><span>Total charges : <strong>{money(totalExpenses, currency)}</strong></span></div>
    </section>
    <section className="analytics-insight-grid">
      <article className="analytics-insight-card"><p className="eyebrow">LECTURE DE LA PÉRIODE</p><h3>{totalRevenue >= totalExpenses ? "Les ventes documentées dépassent les charges." : "Les charges enregistrées dépassent les ventes."}</h3><p>{totalRevenue === 0 && totalExpenses === 0 ? "Aucune opération éligible sur cette période. Les graphiques se rempliront à mesure que vos documents et dépenses seront enregistrés." : "Écart documentaire : " + money(totalRevenue - totalExpenses, currency) + ". Cette comparaison ne tient pas lieu de résultat comptable ni de trésorerie disponible."}</p></article>
      <article className="analytics-insight-card"><p className="eyebrow">COUVERTURE DES DONNÉES</p><h3>{visible.reduce((s, m) => s + m.documents + m.expenseCount, 0)} opérations sur la période</h3><p>{visible.filter(m => m.documents + m.expenseCount > 0).length} mois avec activité sur {period}. Les brouillons et documents annulés sont exclus.</p></article>
    </section>
    <section className="analytics-record-grid">
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">VENTES</p><h2>Documents récents</h2></div><span>{documents.length}</span></div>
        {documents.length ? documents.map(d => <div className="analytics-record" key={d.number}><div><strong>{d.number}</strong><small>{d.type?.replaceAll("_", " ")} · {d.date}</small></div><b>{money(d.amount, currency)}</b></div>) : <p className="analytics-empty">Aucun document de vente éligible.</p>}
      </article>
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">CHARGES</p><h2>Dépenses récentes</h2></div><span>{expenses.length}</span></div>
        {expenses.length ? expenses.map(e => <div className="analytics-record" key={e.number}><div><strong>{e.number}</strong><small>{e.description} · {e.date}</small></div><b>{money(e.amount, currency)}</b></div>) : <p className="analytics-empty">Aucune dépense éligible.</p>}
      </article>
    </section>
    <p className="analytics-disclaimer">Périmètre : 5 000 derniers documents et 5 000 dernières dépenses de l’organisation, dans la devise principale. Les devises secondaires ne sont jamais additionnées. Les montants représentent les totaux documentaires, pas les paiements encaissés ou décaissés.</p>
  </div>;
}
