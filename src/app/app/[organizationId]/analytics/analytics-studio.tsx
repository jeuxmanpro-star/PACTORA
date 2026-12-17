"use client";

import { useMemo, useState, useTransition, type CSSProperties } from "react";
import { ChartRenderer, type ChartSeries } from "@/components/visualization/chart-renderer";
import { chartCatalog, chartPalettes, suggestChartKinds, type ChartGoal, type ChartKind, type ChartPaletteId, type VisualizationConfig, visualizationConfigSchema } from "@/lib/visualization";
import { currencyFractionDigits } from "@/lib/money";
import { archiveVisualizationViewAction, saveVisualizationViewAction } from "../studio-actions";
import styles from "./analytics-studio.module.css";

type Snapshot = {
  currency: string;
  monthly_documents: Array<{ period: string; documents: number; invoices: number; invoice_total_minor: number | string; quotes: number }>;
  monthly_payments: Array<{ period: string; amount_minor: number | string; payments: number }>;
  documents_by_type: Array<{ type: string; count: number }>;
  documents_by_status: Array<{ status: string; count: number }>;
};
type DataSource = "documents_monthly" | "invoice_amounts_monthly" | "payments_monthly" | "documents_by_type" | "documents_by_status";
type SavedView = { id: string; name: string; data_source: DataSource; config: unknown; revision: number };

const sourceLabels: Record<DataSource, string> = {
  documents_monthly: "Documents créés par mois",
  invoice_amounts_monthly: "Montant des factures par mois",
  payments_monthly: "Encaissements par mois",
  documents_by_type: "Répartition par type",
  documents_by_status: "Répartition par statut",
};
const typeLabels: Record<string, string> = {
  invoice: "Factures", quote: "Devis", proforma: "Pro forma", credit_note: "Avoirs",
  purchase_order: "Bons de commande", delivery_note: "Bons de livraison",
};
const statusLabels: Record<string, string> = {
  draft: "Brouillons", sent: "Émis", accepted: "Acceptés", rejected: "Refusés",
  partially_paid: "Partiellement payés", paid: "Payés", overdue: "En retard", void: "Annulés",
};
const defaultConfig: VisualizationConfig = {
  title: "Activité commerciale", subtitle: "Évolution des documents de l’organisation",
  kind: "line", goal: "trend", palette: "pactora", style: "clean",
  showLegend: true, showGrid: true, showLabels: true, showValues: true,
  showTrend: false, animate: false, lineInterpolation: "smooth", period: "12m", comparison: "none",
};

function minorToMajor(value: number | string, currency: string) {
  return Number(value) / (10 ** currencyFractionDigits(currency));
}
function parseConfig(value: unknown): VisualizationConfig | null {
  const result = visualizationConfigSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function AnalyticsStudio({ organizationId, snapshot, savedViews, canManage }: { organizationId: string; snapshot: Snapshot; savedViews: SavedView[]; canManage: boolean }) {
  const [source, setSource] = useState<DataSource>("documents_monthly");
  const [config, setConfig] = useState<VisualizationConfig>(defaultConfig);
  const [selectedViewId, setSelectedViewId] = useState("");
  const [viewName, setViewName] = useState("Ma vue analytique");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  const dataset = useMemo(() => {
    const periodCount = config.period === "3m" ? 3 : config.period === "6m" ? 6 : config.period === "24m" ? 24 : 12;
    if (source === "documents_monthly") {
      const allRows = snapshot.monthly_documents;
      const rows = allRows.slice(-periodCount);
      const offset = config.comparison === "previous_year" ? 12 : periodCount;
      const previousRows = config.comparison !== "none" && periodCount < 24 ? allRows.slice(-(periodCount + offset), -offset) : [];
      const series: ChartSeries[] = [
        { name: "Tous les documents", values: rows.map((row) => row.documents) },
        { name: "Factures émises", values: rows.map((row) => row.invoices) },
        { name: "Devis", values: rows.map((row) => row.quotes) },
      ];
      if (previousRows.length === rows.length) series.push({ name: config.comparison === "previous_year" ? "Documents · année précédente" : "Documents · période précédente", values: previousRows.map((row) => row.documents) });
      return {
        labels: rows.map((row) => row.period),
        series,
        total: rows.reduce((sum, row) => sum + row.documents, 0),
      };
    }
    if (source === "invoice_amounts_monthly") {
      const allRows = snapshot.monthly_documents;
      const rows = allRows.slice(-periodCount);
      const offset = config.comparison === "previous_year" ? 12 : periodCount;
      const previousRows = config.comparison !== "none" && periodCount < 24 ? allRows.slice(-(periodCount + offset), -offset) : [];
      const series: ChartSeries[] = [{ name: `Montant facturé · ${snapshot.currency}`, values: rows.map((row) => minorToMajor(row.invoice_total_minor, snapshot.currency)) }];
      if (previousRows.length === rows.length) series.push({ name: config.comparison === "previous_year" ? "Montant facturé · année précédente" : "Montant facturé · période précédente", values: previousRows.map((row) => minorToMajor(row.invoice_total_minor, snapshot.currency)) });
      return {
        labels: rows.map((row) => row.period),
        series,
        total: rows.reduce((sum, row) => sum + minorToMajor(row.invoice_total_minor, snapshot.currency), 0),
      };
    }
    if (source === "payments_monthly") {
      const allRows = snapshot.monthly_payments;
      const rows = allRows.slice(-periodCount);
      const offset = config.comparison === "previous_year" ? 12 : periodCount;
      const previousRows = config.comparison !== "none" && periodCount < 24 ? allRows.slice(-(periodCount + offset), -offset) : [];
      const series: ChartSeries[] = [{ name: `Encaissements · ${snapshot.currency}`, values: rows.map((row) => minorToMajor(row.amount_minor, snapshot.currency)) }];
      if (previousRows.length === rows.length) series.push({ name: config.comparison === "previous_year" ? "Encaissements · année précédente" : "Encaissements · période précédente", values: previousRows.map((row) => minorToMajor(row.amount_minor, snapshot.currency)) });
      return {
        labels: rows.map((row) => row.period),
        series,
        total: rows.reduce((sum, row) => sum + minorToMajor(row.amount_minor, snapshot.currency), 0),
      };
    }
    if (source === "documents_by_type") {
      const rows = snapshot.documents_by_type;
      return { labels: rows.map((row) => typeLabels[row.type] ?? row.type), series: [{ name: "Documents", values: rows.map((row) => row.count) }], total: rows.reduce((sum, row) => sum + row.count, 0) };
    }
    const rows = snapshot.documents_by_status;
    return { labels: rows.map((row) => statusLabels[row.status] ?? row.status), series: [{ name: "Documents", values: rows.map((row) => row.count) }], total: rows.reduce((sum, row) => sum + row.count, 0) };
  }, [config.comparison, config.period, snapshot, source]);

  function updateConfig<K extends keyof VisualizationConfig>(key: K, value: VisualizationConfig[K]) {
    setConfig((current) => ({ ...current, [key]: value }));
  }
  function changeSource(value: DataSource) {
    setSource(value);
    setSelectedViewId("");
    setViewName(sourceLabels[value]);
    const kind: ChartKind = value === "documents_monthly" ? "line" : value === "payments_monthly" || value === "invoice_amounts_monthly" ? "area" : "donut";
    const goal: ChartGoal = value === "documents_monthly" || value === "payments_monthly" || value === "invoice_amounts_monthly" ? "trend" : "composition";
    setConfig((current) => ({ ...current, title: sourceLabels[value], kind, goal, comparison: "none" }));
  }
  function loadView(id: string) {
    const view = savedViews.find((item) => item.id === id);
    if (!view) { setSelectedViewId(""); return; }
    const parsed = parseConfig(view.config);
    if (!parsed) { setMessage("Cette vue contient une configuration ancienne ou invalide."); return; }
    setSource(view.data_source);
    setConfig(parsed);
    setSelectedViewId(view.id);
    setViewName(view.name);
    setMessage("");
  }
  function saveView() {
    const form = new FormData();
    form.set("organizationId", organizationId);
    if (selectedViewId) form.set("viewId", selectedViewId);
    form.set("name", viewName);
    form.set("dataSource", source);
    form.set("config", JSON.stringify(config));
    startTransition(async () => {
      const result = await saveVisualizationViewAction(form);
      setMessage(result.success ?? result.error ?? "Enregistrement terminé.");
      if (result.id) setSelectedViewId(result.id);
    });
  }
  function exportCsv() {
    const quote = (value: string | number) => {
      const raw = String(value);
      const safe = /^[=+@-]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const rows = [
      ["Catégorie", ...dataset.series.map((item) => item.name)],
      ...dataset.labels.map((label, index) => [label, ...dataset.series.map((item) => item.values[index] ?? 0)]),
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(quote).join(";")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pactora-" + source + "-" + config.period + ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function archiveView() {
    if (!selectedViewId) return;
    const form = new FormData();
    form.set("organizationId", organizationId);
    form.set("viewId", selectedViewId);
    startTransition(async () => {
      const result = await archiveVisualizationViewAction(form);
      setMessage(result.success ?? result.error ?? "Archivage terminé.");
      if (result.success) { setSelectedViewId(""); setViewName("Ma vue analytique"); }
    });
  }

  const suggestions = suggestChartKinds(config.goal);
  const currentDefinition = chartCatalog.find((item) => item.kind === config.kind);
  const palette = chartPalettes[config.palette as ChartPaletteId];

  return <div className={styles.studio}>
    <section className={styles.toolbar}>
      <div className={styles.toolbarTop}>
        <label>Je veux analyser
          <select value={source} onChange={(event) => changeSource(event.target.value as DataSource)}>
            {Object.entries(sourceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Période
          <select value={config.period} disabled={source === "documents_by_type" || source === "documents_by_status"} onChange={(event) => { const value = event.target.value as VisualizationConfig["period"]; setConfig((current) => ({ ...current, period: value, comparison: value === "24m" ? "none" : current.comparison })); }}>
            <option value="3m">3 derniers mois</option><option value="6m">6 derniers mois</option><option value="12m">12 derniers mois</option><option value="24m">24 derniers mois</option>
          </select>
        </label>
        <label>Comparer à
          <select value={config.comparison} disabled={source === "documents_by_type" || source === "documents_by_status" || config.period === "24m"} onChange={(event) => updateConfig("comparison", event.target.value as VisualizationConfig["comparison"])}>
            <option value="none">Aucune comparaison</option><option value="previous_period">Période précédente</option><option value="previous_year">Même période l’année précédente</option>
          </select>
        </label>
        <label>Type de graphique
          <select value={config.kind} onChange={(event) => { const kind = event.target.value as ChartKind; setConfig((current) => ({ ...current, kind, target: kind === "gauge" ? current.target ?? 100 : current.target })); }}>
            {chartCatalog.map((item) => <option key={item.kind} value={item.kind}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <div className={styles.toolbarBottom}>
        <label>Style
          <select value={config.style} onChange={(event) => updateConfig("style", event.target.value as VisualizationConfig["style"])}>
            <option value="clean">Clair</option><option value="editorial">Éditorial</option><option value="soft">Doux</option><option value="bold">Contrasté</option><option value="technical">Technique</option>
          </select>
        </label>
        {config.kind === "gauge" ? <label>Objectif à atteindre
          <input type="number" min="1" max="1000000000000" value={config.target ?? 100} onChange={(event) => updateConfig("target", Math.max(1, Number(event.target.value) || 1))}/>
        </label> : null}
        <label>Palette
          <select value={config.palette} onChange={(event) => updateConfig("palette", event.target.value as ChartPaletteId)}>
            <option value="pactora">PACTORA</option><option value="mineral">Minérale</option><option value="forest">Forêt</option><option value="earth">Terre</option><option value="monochrome">Monochrome</option><option value="contrast">Contraste</option>
          </select>
        </label>
        <label className={styles.check}><input type="checkbox" checked={config.showGrid} onChange={(event) => updateConfig("showGrid", event.target.checked)}/> Grille</label>
        <label className={styles.check}><input type="checkbox" checked={config.showLegend} onChange={(event) => updateConfig("showLegend", event.target.checked)}/> Légende</label>
        <label className={styles.check}><input type="checkbox" checked={config.showValues} onChange={(event) => updateConfig("showValues", event.target.checked)}/> Valeurs</label>
        {["line", "area", "stacked_area"].includes(config.kind) ? <>
          <label>Tracé de la courbe
            <select value={config.lineInterpolation} onChange={(event) => updateConfig("lineInterpolation", event.target.value as VisualizationConfig["lineInterpolation"])}>
              <option value="smooth">Courbe lissée</option><option value="straight">Segments droits</option><option value="step">En escalier</option>
            </select>
          </label>
          <label className={styles.check}><input type="checkbox" checked={config.showTrend} onChange={(event) => updateConfig("showTrend", event.target.checked)}/> Ligne de tendance</label>
        </> : null}
        <label className={styles.check}><input type="checkbox" checked={config.animate} onChange={(event) => updateConfig("animate", event.target.checked)}/> Animation douce</label>
      </div>
    </section>

    <section className={styles.visualCard} data-style={config.style} style={{ "--chart-accent": palette[0], "--chart-grid": "var(--workspace-line, #e9ebed)", "--chart-muted": "var(--workspace-muted, #737982)", "--chart-text": "var(--workspace-ink, #24282d)", "--chart-surface": "var(--workspace-panel, #ffffff)" } as CSSProperties}>
      <div className={styles.visualHeader}>
        <div><p className={styles.eyebrow}>APERÇU EN DIRECT · {snapshot.currency}</p><h2>{config.title}</h2><p>{source === "documents_by_type" || source === "documents_by_status" ? "Répartition de l’ensemble des documents de l’organisation." : config.subtitle || currentDefinition?.description}</p></div>
        <span className={styles.total}><strong>{dataset.total.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}</strong><small>{source === "payments_monthly" || source === "invoice_amounts_monthly" ? snapshot.currency : "éléments observés"}</small></span>
      </div>
      {currentDefinition ? <div className={styles.chartHint}><strong>{currentDefinition.label}</strong><span>{currentDefinition.bestFor}</span>{currentDefinition.caution ? <em>{currentDefinition.caution}</em> : null}</div> : null}
      <ChartRenderer kind={config.kind} labels={dataset.labels} series={dataset.series} palette={config.palette} style={config.style} showGrid={config.showGrid} showLegend={config.showLegend} showValues={config.showValues} showLabels={config.showLabels} showTrend={config.showTrend} animate={config.animate} lineInterpolation={config.lineInterpolation} target={config.target} currency={source === "payments_monthly" || source === "invoice_amounts_monthly" ? snapshot.currency : undefined}/>
      {config.kind !== "table" ? <details className={styles.dataDetails}><summary>Afficher les données en tableau</summary><div><table><thead><tr><th>Catégorie</th>{dataset.series.map((item) => <th key={item.name}>{item.name}</th>)}</tr></thead><tbody>{dataset.labels.map((label, index) => <tr key={label}><th>{label}</th>{dataset.series.map((item) => <td key={item.name}>{(item.values[index] ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 })}</td>)}</tr>)}</tbody></table></div></details> : null}
      {["pie", "donut"].includes(config.kind) && dataset.labels.length > 5 ? <p className={styles.chartWarning}>Cette répartition contient plus de cinq catégories. Pour mieux comparer les valeurs, essayez les barres horizontales.</p> : null}
      <div className={styles.visualFoot}><span>Source : données réelles de l’organisation</span><span>{dataset.labels.length} période(s) / catégorie(s)</span></div>
    </section>

    <section className={styles.savePanel}>
      <div><p className={styles.eyebrow}>VOS VUES ENREGISTRÉES</p><h3>Conserver cette configuration</h3><p>Enregistrez vos choix de mesure, type, palette et période pour les retrouver.</p></div>
      <div className={styles.saveControls}>
        <select value={selectedViewId} onChange={(event) => loadView(event.target.value)} aria-label="Charger une vue enregistrée">
          <option value="">Nouvelle vue</option>{savedViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}
        </select>
        <input value={viewName} onChange={(event) => setViewName(event.target.value)} maxLength={80} aria-label="Nom de la vue"/>
        <button type="button" onClick={exportCsv}>Exporter CSV</button>
        <button type="button" onClick={saveView} disabled={!canManage || pending}>{pending ? "Enregistrement…" : "Enregistrer la vue"}</button>
        {selectedViewId && canManage ? <button type="button" className={styles.archive} onClick={archiveView} disabled={pending}>Archiver</button> : null}
      </div>
      {message ? <p className={styles.message} role="status">{message}</p> : null}
      {!canManage ? <p className={styles.readOnly}>Votre rôle permet de consulter et de modifier l’aperçu, mais seuls les responsables peuvent enregistrer des vues partagées.</p> : null}
    </section>
    <section className={styles.suggestions}>
      <p className={styles.eyebrow}>SUGGESTIONS ADAPTÉES À L’ANALYSE</p>
      <div>{suggestions.map((kind) => { const item = chartCatalog.find((chart) => chart.kind === kind); return item ? <button key={kind} type="button" className={config.kind === kind ? styles.suggestedActive : ""} onClick={() => updateConfig("kind", kind)}>{item.label}</button> : null; })}</div>
    </section>
  </div>;
}
