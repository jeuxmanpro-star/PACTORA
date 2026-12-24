"use client";

import { useMemo, useState } from "react";
import { formatMinorAmount } from "@/lib/money";

type Month = { key: string; label: string; revenue: string; expenses: string; documents: number; expenseCount: number };
type RecordItem = { number: string; date: string; amount: string; status: string; type?: string; description?: string };
type Props = { months: Month[]; currency: string; documents: RecordItem[]; expenses: RecordItem[] };

function money(value: bigint, currency: string) { return formatMinorAmount(value, currency); }
function csvCell(value: string | number) { return '"' + String(value).replaceAll('"', '""') + '"'; }
function chartHeight(value: bigint, max: bigint) {
  if (max <= 0n) return "2%";
  const scaled = Number(value * 10_000n / max) / 100;
  return Math.max(2, Math.min(100, scaled)) + "%";
}

export function AnalyticsStudio({ months, currency, documents, expenses }: Props) {
  const [period, setPeriod] = useState(12);
  const [chart, setChart] = useState<"area" | "bar">("area");
  const [series, setSeries] = useState<"both" | "revenue" | "expenses">("both");
  const visible = useMemo(() => months.slice(-period), [months, period]);
  const totals = visible.reduce((sum, month) => ({
    revenue: sum.revenue + BigInt(month.revenue),
    expenses: sum.expenses + BigInt(month.expenses),
  }), { revenue: 0n, expenses: 0n });
  const max = visible.reduce((largest, month) => {
    const revenue = BigInt(month.revenue);
    const expenseTotal = BigInt(month.expenses);
    return revenue > largest ? (revenue > expenseTotal ? revenue : expenseTotal) : (expenseTotal > largest ? expenseTotal : largest);
  }, 1n);
  const exportCsv = () => {
    const rows = [["Période", "Ventes documentées (unités mineures)", "Charges enregistrées (unités mineures)", "Nombre de documents", "Nombre de dépenses"],
      ...visible.map(month => [month.key, month.revenue, month.expenses, month.documents, month.expenseCount])];
    const blob = new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pactora-rapport-analytique.csv";
    link.click();
    URL.revokeObjectURL(url);
  };
  return <div className="analytics-studio">
    <section className="analytics-chart-panel">
      <div className="analytics-panel-head"><div><p className="eyebrow">ÉVOLUTION COMPARÉE</p><h2>Ventes et charges</h2><p>Montants enregistrés par mois · {currency}</p></div>
        <button type="button" className="analytics-export" onClick={exportCsv}>↓ Exporter CSV</button>
      </div>
      <div className="analytics-toolbar">
        <div className="analytics-segments" aria-label="Période">
          {[3, 6, 12].map(monthCount => <button key={monthCount} type="button" aria-pressed={period === monthCount} className={period === monthCount ? "is-selected" : ""} onClick={() => setPeriod(monthCount)}>{monthCount} mois</button>)}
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
        <div className="analytics-columns">{visible.map(month => {
          const revenue = BigInt(month.revenue);
          const expenseTotal = BigInt(month.expenses);
          return <div className="analytics-month" key={month.key}>
            <div className="analytics-bars">
              {series !== "expenses" && <div className="analytics-bar revenue-bar" style={{ height: chartHeight(revenue, max) }} title={"Ventes : " + money(revenue, currency)} />}
              {series !== "revenue" && <div className="analytics-bar expense-bar" style={{ height: chartHeight(expenseTotal, max) }} title={"Charges : " + money(expenseTotal, currency)} />}
            </div><span>{month.label}</span>
          </div>;
        })}</div>
      </div>
      <div className="analytics-chart-footer"><span>Total ventes : <strong>{money(totals.revenue, currency)}</strong></span><span>Total charges : <strong>{money(totals.expenses, currency)}</strong></span></div>
    </section>
    <section className="analytics-insight-grid">
      <article className="analytics-insight-card"><p className="eyebrow">LECTURE DE LA PÉRIODE</p><h3>{totals.revenue >= totals.expenses ? "Les ventes documentées dépassent les charges." : "Les charges enregistrées dépassent les ventes."}</h3><p>{totals.revenue === 0n && totals.expenses === 0n ? "Aucune opération éligible sur cette période. Les graphiques se rempliront à mesure que vos documents et dépenses seront enregistrés." : "Écart documentaire : " + money(totals.revenue - totals.expenses, currency) + ". Cette comparaison ne tient pas lieu de résultat comptable ni de trésorerie disponible."}</p></article>
      <article className="analytics-insight-card"><p className="eyebrow">COUVERTURE DES DONNÉES</p><h3>{visible.reduce((sum, month) => sum + month.documents + month.expenseCount, 0)} opérations sur la période</h3><p>{visible.filter(month => month.documents + month.expenseCount > 0).length} mois avec activité sur {period}. Les brouillons et documents annulés sont exclus.</p></article>
    </section>
    <section className="analytics-record-grid">
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">VENTES</p><h2>Documents récents</h2></div><span>{documents.length}</span></div>
        {documents.length ? documents.map(document => <div className="analytics-record" key={document.number}><div><strong>{document.number}</strong><small>{document.type?.replaceAll("_", " ")} · {document.date}</small></div><b>{money(BigInt(document.amount), currency)}</b></div>) : <p className="analytics-empty">Aucun document de vente éligible.</p>}
      </article>
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">CHARGES</p><h2>Dépenses récentes</h2></div><span>{expenses.length}</span></div>
        {expenses.length ? expenses.map(expense => <div className="analytics-record" key={expense.number}><div><strong>{expense.number}</strong><small>{expense.description} · {expense.date}</small></div><b>{money(BigInt(expense.amount), currency)}</b></div>) : <p className="analytics-empty">Aucune dépense éligible.</p>}
      </article>
    </section>
    <p className="analytics-disclaimer">Périmètre : 5 000 derniers documents et 5 000 dernières dépenses de l’organisation, dans la devise principale. Les devises secondaires ne sont jamais additionnées. Les montants représentent les totaux documentaires, pas les paiements encaissés ou décaissés. L’export CSV conserve les montants en unités monétaires mineures pour éviter toute perte de précision.</p>
  </div>;
}
