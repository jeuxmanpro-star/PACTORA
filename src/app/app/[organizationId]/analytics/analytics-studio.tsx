"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { formatMinorAmount } from "@/lib/money";
import { PactoraChartState, PactoraHeatmap, PactoraProgressRing, PactoraSparkline, PactoraTimeline, PactoraTreemap, PactoraWaterfallChart } from "@/components/motion";

type Month = { key: string; label: string; revenue: string; expenses: string; documents: number; expenseCount: number };
type RecordItem = { number: string; date: string; amount: string; status: string; type?: string; description?: string; category?: string | null };
type Props = { months: Month[]; currency: string; documents: RecordItem[]; expenses: RecordItem[]; operationMix: { label: string; value: number }[] };
type ChartKind = "area" | "line" | "bar" | "stacked" | "donut" | "heatmap";

function money(value: bigint, currency: string) { return formatMinorAmount(value, currency); }
function csvCell(value: string | number) { return '"' + String(value).replaceAll('"', '""') + '"'; }
function chartHeight(value: bigint, max: bigint) {
  if (max <= 0n) return "2%";
  const scaled = Number(value * 10_000n / max) / 100;
  return Math.max(2, Math.min(100, scaled)) + "%";
}
function ratio(value: bigint, max: bigint) {
  if (max <= 0n) return 0;
  return Number(value * 10_000n / max) / 10_000;
}
function linePoints(values: bigint[], max: bigint) {
  return values.map((value, index) => {
    const x = values.length < 2 ? 480 : 28 + index * 904 / (values.length - 1);
    const y = 208 - ratio(value, max) * 176;
    return [x, y] as const;
  });
}
function pointString(points: readonly (readonly [number, number])[]) {
  return points.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" ");
}

const chartOptions: { value: ChartKind; label: string }[] = [
  { value: "area", label: "Aires" },
  { value: "line", label: "Courbes" },
  { value: "bar", label: "Histogramme" },
  { value: "stacked", label: "Empilé" },
  { value: "donut", label: "Anneau" },
  { value: "heatmap", label: "Activité" },
];

export function AnalyticsStudio({ months, currency, documents, expenses, operationMix }: Props) {
  const [period, setPeriod] = useState(12);
  const [chart, setChart] = useState<ChartKind>("area");
  const [series, setSeries] = useState<"both" | "revenue" | "expenses">("both");
  const [showDataTable, setShowDataTable] = useState(false);
  const visible = useMemo(() => months.slice(-period), [months, period]);
  const totals = visible.reduce((sum, month) => ({
    revenue: sum.revenue + BigInt(month.revenue),
    expenses: sum.expenses + BigInt(month.expenses),
  }), { revenue: 0n, expenses: 0n });
  // Recompute each chart's scale from the series currently visible.
  // Keeping hidden series in the denominator makes filtered charts look artificially empty.
  const max = visible.reduce((largest, month) => {
    const revenue = series === "expenses" ? 0n : BigInt(month.revenue);
    const expenseTotal = series === "revenue" ? 0n : BigInt(month.expenses);
    const current = revenue > expenseTotal ? revenue : expenseTotal;
    return current > largest ? current : largest;
  }, 1n);
  const maxStack = visible.reduce((largest, month) => {
    const revenue = series === "expenses" ? 0n : BigInt(month.revenue);
    const expenseTotal = series === "revenue" ? 0n : BigInt(month.expenses);
    const combined = revenue + expenseTotal;
    return combined > largest ? combined : largest;
  }, 1n);
  const maxActivity = Math.max(1, ...visible.map(month => month.documents + month.expenseCount));
  const chartSeriesDescription = visible.map(month => [
    month.label,
    ...(series !== "expenses" ? [`ventes ${money(BigInt(month.revenue), currency)}`] : []),
    ...(series !== "revenue" ? [`charges ${money(BigInt(month.expenses), currency)}`] : []),
  ].join(" : ")).join(". ");
  const revenuePoints = linePoints(visible.map(month => BigInt(month.revenue)), max);
  const expensePoints = linePoints(visible.map(month => BigInt(month.expenses)), max);
  const donutTotal = (series === "expenses" ? 0n : totals.revenue) + (series === "revenue" ? 0n : totals.expenses);
  const circumference = 2 * Math.PI * 70;
  const revenueShare = donutTotal > 0n && series !== "expenses" ? ratio(totals.revenue, donutTotal) : 0;
  const expenseShare = donutTotal > 0n && series !== "revenue" ? ratio(totals.expenses, donutTotal) : 0;
  const activeMonths = visible.filter(month => month.documents + month.expenseCount > 0).length;
  const sparkValues = (values: bigint[]) => {
    const peak = values.reduce((largest, value) => value > largest ? value : largest, 0n);
    return values.map(value => peak > 0n ? Number(value * 1000n / peak) : 0);
  };
  const revenueTrend = sparkValues(visible.map(month => BigInt(month.revenue)));
  const expenseTrend = sparkValues(visible.map(month => BigInt(month.expenses)));
  const recentOperations = useMemo(() => [
    ...documents.map((item, index) => ({
      id: `document-${item.number}-${index}`,
      date: item.date,
      title: item.number,
      description: `${item.type?.replaceAll("_", " ") || "Document"} · ${item.status}`,
      tone: "brand" as const,
    })),
    ...expenses.map((item, index) => ({
      id: `expense-${item.number}-${index}`,
      date: item.date,
      title: item.number,
      description: `Dépense · ${item.description || item.status}`,
      tone: "warning" as const,
    })),
  ].sort((a, b) => {
    const left = Date.parse(a.date), right = Date.parse(b.date);
    return Number.isFinite(left) && Number.isFinite(right) ? right - left : b.date.localeCompare(a.date);
  }).slice(0, 8), [documents, expenses]);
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
        <div className="analytics-segments" role="group" aria-label="Période">
          {[3, 6, 12].map(monthCount => <button key={monthCount} type="button" aria-pressed={period === monthCount} className={period === monthCount ? "is-selected" : ""} onClick={() => setPeriod(monthCount)}>{monthCount} mois</button>)}
        </div>
        <div className="analytics-chart-types" role="group" aria-label="Type de visualisation">
          {chartOptions.map(option => <button key={option.value} type="button" aria-pressed={chart === option.value} className={chart === option.value ? "is-selected" : ""} onClick={() => setChart(option.value)}>{option.label}</button>)}
        </div>
      </div>
      {chart !== "heatmap" && <div className="analytics-legend">
        <button type="button" className={series === "revenue" ? "is-muted" : ""} aria-pressed={series !== "expenses"} onClick={() => setSeries(series === "revenue" ? "both" : "revenue")}><i className="legend-revenue"/>Ventes</button>
        <button type="button" className={series === "expenses" ? "is-muted" : ""} aria-pressed={series !== "revenue"} onClick={() => setSeries(series === "expenses" ? "both" : "expenses")}><i className="legend-expenses"/>Charges</button>
      </div>}
      {(chart === "area" || chart === "line") && <div className={"analytics-line-plot " + (chart === "area" ? "is-area" : "is-line")} role="img" aria-label={`${chart === "area" ? "Graphique en aires" : "Courbes"} des ventes et charges mensuelles. ${chartSeriesDescription}`}>
        <div className="analytics-gridlines"><span/><span/><span/><span/></div>
        <svg viewBox="0 0 960 232" preserveAspectRatio="none" aria-hidden="true">
          {series !== "expenses" && chart === "area" && <polygon points={"28,208 " + pointString(revenuePoints) + " 932,208"} className="analytics-area-revenue"/>}
          {series !== "revenue" && chart === "area" && <polygon points={"28,208 " + pointString(expensePoints) + " 932,208"} className="analytics-area-expenses"/>}
          {series !== "expenses" && <polyline points={pointString(revenuePoints)} className="analytics-line-revenue"/>}
          {series !== "revenue" && <polyline points={pointString(expensePoints)} className="analytics-line-expenses"/>}
          {series !== "expenses" && revenuePoints.map(([x,y],i)=><circle key={"r"+i} cx={x} cy={y} r="3.5" className="analytics-point-revenue"><title>{visible[i].label} · ventes : {money(BigInt(visible[i].revenue),currency)}</title></circle>)}
          {series !== "revenue" && expensePoints.map(([x,y],i)=><circle key={"e"+i} cx={x} cy={y} r="3.5" className="analytics-point-expenses"><title>{visible[i].label} · charges : {money(BigInt(visible[i].expenses),currency)}</title></circle>)}
        </svg>
        <div className="analytics-axis-labels">{visible.map(month=><span key={month.key}>{month.label}</span>)}</div>
      </div>}
      {(chart === "bar" || chart === "stacked") && <div className={"analytics-plot " + (chart === "bar" ? "is-bar" : "is-stacked")} role="img" aria-label={`${chart === "bar" ? "Histogramme" : "Histogramme empilé"} des ventes et charges mensuelles. ${chartSeriesDescription}`}>
        <div className="analytics-gridlines"><span/><span/><span/><span/></div>
        <div className="analytics-columns" style={{gridTemplateColumns:`repeat(${visible.length},minmax(0,1fr))`}}>{visible.map(month => {
          const revenue = BigInt(month.revenue);
          const expenseTotal = BigInt(month.expenses);
          return <div className="analytics-month" key={month.key}>
            <div className={"analytics-bars " + (chart === "stacked" ? "is-stacked" : "")}>
              {chart === "stacked" ? <>
                <div className="analytics-stack" style={{height:chartHeight((series === "expenses" ? expenseTotal : series === "revenue" ? revenue : revenue+expenseTotal),maxStack)}} title={month.label+" · total affiché : "+money((series === "expenses" ? expenseTotal : series === "revenue" ? revenue : revenue+expenseTotal),currency)}>
                  {series !== "expenses" && <i className="revenue-bar" style={{height:chartHeight(revenue,series === "revenue" ? revenue : revenue+expenseTotal)}}/>}
                  {series !== "revenue" && <i className="expense-bar" style={{height:chartHeight(expenseTotal,series === "expenses" ? expenseTotal : revenue+expenseTotal)}}/>}
                </div>
              </> : <>
                {series !== "expenses" && <div className="analytics-bar revenue-bar" style={{height:chartHeight(revenue,max)}} title={"Ventes : "+money(revenue,currency)}/>}
                {series !== "revenue" && <div className="analytics-bar expense-bar" style={{height:chartHeight(expenseTotal,max)}} title={"Charges : "+money(expenseTotal,currency)}/>}
              </>}
            </div><span>{month.label}</span>
          </div>;
        })}</div>
      </div>}
      {chart === "donut" && <div className="analytics-donut-layout">
        <svg viewBox="0 0 180 180" role="img" aria-label={"Répartition de "+money(donutTotal,currency)+" : ventes "+Math.round(revenueShare*100)+" %, charges "+Math.round(expenseShare*100)+" %"}>
          <circle cx="90" cy="90" r="70" className="analytics-donut-track"/>
          {revenueShare > 0 && <circle cx="90" cy="90" r="70" className="analytics-donut-revenue" strokeDasharray={(revenueShare*circumference)+" "+circumference}/>}
          {expenseShare > 0 && <circle cx="90" cy="90" r="70" className="analytics-donut-expenses" strokeDasharray={(expenseShare*circumference)+" "+circumference} strokeDashoffset={-(revenueShare*circumference)}/>}
          <text x="90" y="84" textAnchor="middle" className="analytics-donut-total">{money(donutTotal,currency)}</text><text x="90" y="103" textAnchor="middle" className="analytics-donut-caption">TOTAL</text>
        </svg>
        <div className="analytics-donut-legend">
          {series !== "expenses" && <div><i className="legend-revenue"/><span>Ventes documentées</span><strong>{money(totals.revenue,currency)}</strong><small>{Math.round(revenueShare*100)} %</small></div>}
          {series !== "revenue" && <div><i className="legend-expenses"/><span>Charges enregistrées</span><strong>{money(totals.expenses,currency)}</strong><small>{Math.round(expenseShare*100)} %</small></div>}
          {donutTotal === 0n && <p>Aucune donnée positive sur cette période.</p>}
        </div>
      </div>}
      {chart === "heatmap" && <div className="analytics-heatmap" role="img" aria-label={`Carte thermique des documents et dépenses par mois. ${visible.map(month => `${month.label} : ${month.documents} document(s), ${month.expenseCount} dépense(s)`).join(". ")}`}>
        {visible.map(month => { const count=month.documents+month.expenseCount; const intensity=count===0?6:16+(count/maxActivity)*84; return <div key={month.key} className="analytics-heat-cell" style={{"--heat":intensity+"%"} as CSSProperties} title={month.label+" : "+count+" opération(s)"}><strong>{count}</strong><span>{month.label}</span></div>; })}
      </div>}
      <div className="analytics-chart-footer"><span>Total ventes : <strong>{money(totals.revenue, currency)}</strong></span><span>Total charges : <strong>{money(totals.expenses, currency)}</strong></span></div>
      <div className="analytics-data-access"><button type="button" className="analytics-data-toggle" aria-expanded={showDataTable} aria-controls="analytics-source-data" onClick={() => setShowDataTable(value => !value)}>{showDataTable ? "Masquer les données détaillées" : "Afficher les données détaillées"} <span aria-hidden="true">{showDataTable ? "−" : "+"}</span></button><div id="analytics-source-data" className="analytics-data-table-wrap" hidden={!showDataTable}><table className="analytics-data-table"><caption>Données sources du graphique — {period} derniers mois</caption><thead><tr><th scope="col">Période</th><th scope="col">Ventes</th><th scope="col">Charges</th><th scope="col">Documents</th><th scope="col">Dépenses</th></tr></thead><tbody>{visible.map(month=><tr key={month.key}><th scope="row">{month.label}</th><td>{money(BigInt(month.revenue),currency)}</td><td>{money(BigInt(month.expenses),currency)}</td><td>{month.documents}</td><td>{month.expenseCount}</td></tr>)}</tbody></table></div></div>
    </section>

    <section className="analytics-advanced-grid" aria-label="Répartition, activité et chronologie des opérations">
      <article className="analytics-chart-panel">
        <div className="analytics-panel-head"><div><p className="eyebrow">COMPOSITION</p><h2>Répartition des opérations</h2><p>Volume par type de document et catégorie de dépense.</p></div></div>
        {operationMix.length ? <PactoraTreemap ariaLabel="Répartition du volume des opérations par catégorie" items={operationMix} /> : <PactoraChartState state="empty" />}
      </article>
      <article className="analytics-chart-panel">
        <div className="analytics-panel-head"><div><p className="eyebrow">ACTIVITÉ CUMULÉE</p><h2>Progression des opérations</h2><p>Documents et dépenses comptabilisés chaque mois, puis cumulés.</p></div></div>
        {visible.some(month => month.documents + month.expenseCount > 0) ? <PactoraWaterfallChart ariaLabel="Progression cumulée du nombre de documents et dépenses par mois" items={[
          ...visible.map(month => ({ label: month.label, value: month.documents + month.expenseCount })),
          { label: "Total", value: visible.reduce((sum, month) => sum + month.documents + month.expenseCount, 0), total: true },
        ]} valueFormat={value => new Intl.NumberFormat("fr-FR").format(value)} /> : <PactoraChartState state="empty" />}
      </article>
      <article className="analytics-chart-panel">
        <div className="analytics-panel-head"><div><p className="eyebrow">INTENSITÉ MENSUELLE</p><h2>Carte thermique d’activité</h2><p>Comparaison du volume de documents et de dépenses.</p></div></div>
        {visible.some(month => month.documents + month.expenseCount > 0) ? <PactoraHeatmap ariaLabel="Carte thermique des documents et dépenses par mois" rows={["Documents", "Dépenses"]} columns={visible.map(month => month.label)} values={[visible.map(month => month.documents), visible.map(month => month.expenseCount)]} /> : <PactoraChartState state="empty" />}
      </article>
      <article className="analytics-chart-panel">
        <div className="analytics-panel-head"><div><p className="eyebrow">ACTIVITÉ RÉCENTE</p><h2>Chronologie</h2><p>Derniers documents et dépenses enregistrés.</p></div></div>
        {recentOperations.length ? <PactoraTimeline ariaLabel="Chronologie des opérations récentes" items={recentOperations} /> : <PactoraChartState state="empty" />}
      </article>
    </section>
    <section className="analytics-insight-grid">
      <article className="analytics-insight-card"><p className="eyebrow">LECTURE DE LA PÉRIODE</p><h3>{totals.revenue >= totals.expenses ? "Les ventes documentées dépassent les charges." : "Les charges enregistrées dépassent les ventes."}</h3><p>{totals.revenue === 0n && totals.expenses === 0n ? "Aucune opération éligible sur cette période. Les graphiques se rempliront à mesure que vos documents et dépenses seront enregistrés." : "Écart documentaire : " + money(totals.revenue - totals.expenses, currency) + ". Cette comparaison ne tient pas lieu de résultat comptable ni de trésorerie disponible."}</p></article>
      <article className="analytics-insight-card"><p className="eyebrow">COUVERTURE & TENDANCES</p><h3>{visible.reduce((sum, month) => sum + month.documents + month.expenseCount, 0)} opérations sur la période</h3><p>{activeMonths} mois avec activité sur {period}. Les brouillons et documents annulés sont exclus.</p><div className="analytics-coverage-visuals"><div><PactoraProgressRing value={activeMonths / period} label={`${activeMonths}/${period}`} size={82} /><small>Mois actifs</small></div><div className="analytics-mini-trends"><div><span>Ventes</span><PactoraSparkline values={revenueTrend} ariaLabel="Tendance relative des ventes documentées" /></div><div><span>Charges</span><PactoraSparkline values={expenseTrend} ariaLabel="Tendance relative des charges enregistrées" color="#8c9991" /></div></div></div></article>
    </section>
    <section className="analytics-record-grid">
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">VENTES</p><h2>Documents récents</h2></div><span>{documents.length}</span></div>
        {documents.length ? documents.map(document => <div className="analytics-record" key={document.number}><div><strong>{document.number}</strong><small>{document.type?.replaceAll("_", " ")} · {document.date}</small></div><b>{money(BigInt(document.amount), currency)}</b></div>) : <p className="analytics-empty">Aucun document de vente éligible.</p>}
      </article>
      <article className="analytics-record-panel"><div className="analytics-panel-head"><div><p className="eyebrow">CHARGES</p><h2>Dépenses récentes</h2></div><span>{expenses.length}</span></div>
        {expenses.length ? expenses.map(expense => <div className="analytics-record" key={expense.number}><div><strong>{expense.number}</strong><small>{expense.description} · {expense.date}</small></div><b>{money(BigInt(expense.amount), currency)}</b></div>) : <p className="analytics-empty">Aucune dépense éligible.</p>}
      </article>
    </section>
    <p className="analytics-disclaimer">Périmètre : tous les documents et dépenses éligibles sur les 12 mois affichés, dans la devise principale. Les devises secondaires ne sont jamais additionnées. Les montants représentent les totaux documentaires, pas les paiements encaissés ou décaissés. L’export CSV conserve les montants en unités monétaires mineures pour éviter toute perte de précision.</p>
  </div>;
}
