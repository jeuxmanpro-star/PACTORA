import { z } from "zod";

export const chartKinds = [
  "line", "area", "stacked_area", "column", "stacked_column", "bar", "stacked_bar",
  "pie", "donut", "scatter", "bubble", "radar", "heatmap", "funnel", "waterfall",
  "treemap", "histogram", "gauge", "kpi", "table",
] as const;
export type ChartKind = typeof chartKinds[number];

export const chartGoals = ["trend", "comparison", "composition", "distribution", "relationship", "flow", "performance", "detail"] as const;
export type ChartGoal = typeof chartGoals[number];

export type ChartCapability = "time" | "category" | "numeric" | "multi-series" | "hierarchy" | "stages";
export type ChartDefinition = {
  kind: ChartKind;
  label: string;
  goal: ChartGoal;
  description: string;
  bestFor: string;
  capabilities: ChartCapability[];
  caution?: string;
};

export const chartCatalog: ChartDefinition[] = [
  { kind: "line", label: "Courbe", goal: "trend", description: "Évolution d'une mesure dans le temps.", bestFor: "Tendances mensuelles, activité, revenus.", capabilities: ["time", "numeric", "multi-series"] },
  { kind: "area", label: "Aire", goal: "trend", description: "Tendance avec volume visuel sous la courbe.", bestFor: "Volumes cumulés et évolution d'une série.", capabilities: ["time", "numeric"] },
  { kind: "stacked_area", label: "Aires empilées", goal: "composition", description: "Évolution de plusieurs composantes d'un total.", bestFor: "Répartition d'un total au fil du temps.", capabilities: ["time", "numeric", "multi-series"] },
  { kind: "column", label: "Colonnes", goal: "comparison", description: "Comparaison verticale entre catégories.", bestFor: "Comparer quelques périodes ou familles.", capabilities: ["category", "numeric", "multi-series"] },
  { kind: "stacked_column", label: "Colonnes empilées", goal: "composition", description: "Comparer des catégories et leur composition.", bestFor: "Répartition par catégorie et par période.", capabilities: ["category", "numeric", "multi-series"] },
  { kind: "bar", label: "Barres horizontales", goal: "comparison", description: "Comparer des catégories, même avec de longs libellés.", bestFor: "Classements, clients, produits et dépenses.", capabilities: ["category", "numeric", "multi-series"] },
  { kind: "stacked_bar", label: "Barres empilées", goal: "composition", description: "Montrer la contribution de plusieurs séries.", bestFor: "Composition des ventes ou dépenses.", capabilities: ["category", "numeric", "multi-series"] },
  { kind: "pie", label: "Secteurs", goal: "composition", description: "Part de chaque catégorie dans un ensemble.", bestFor: "Petites répartitions de trois à cinq catégories.", capabilities: ["category", "numeric"], caution: "À éviter avec beaucoup de catégories ou pour comparer des valeurs proches." },
  { kind: "donut", label: "Anneau", goal: "composition", description: "Répartition avec un total central.", bestFor: "Parts d'un total avec peu de catégories.", capabilities: ["category", "numeric"], caution: "Limiter le nombre de segments et afficher les valeurs." },
  { kind: "scatter", label: "Nuage de points", goal: "relationship", description: "Relation entre deux mesures numériques.", bestFor: "Délais et montants, prix et volumes.", capabilities: ["numeric"] },
  { kind: "bubble", label: "Bulles", goal: "relationship", description: "Relation entre deux mesures et une troisième variable de taille.", bestFor: "Comparer des entités sur trois dimensions.", capabilities: ["numeric", "category"] },
  { kind: "radar", label: "Radar", goal: "comparison", description: "Comparer plusieurs dimensions pour un petit nombre d'entités.", bestFor: "Profils de performance et évaluations multi-critères.", capabilities: ["category", "numeric", "multi-series"], caution: "Réserver aux dimensions comparables et peu nombreuses." },
  { kind: "heatmap", label: "Carte thermique", goal: "distribution", description: "Intensité selon deux dimensions.", bestFor: "Activité par jour et heure, cohortes et matrices.", capabilities: ["category", "numeric"] },
  { kind: "funnel", label: "Entonnoir", goal: "flow", description: "Volumes à chaque étape d'un processus.", bestFor: "Prospects, devis, commandes et conversions.", capabilities: ["stages", "numeric"] },
  { kind: "waterfall", label: "Cascade", goal: "performance", description: "Contribution positive ou négative à une variation.", bestFor: "Passage du chiffre brut au résultat net.", capabilities: ["category", "numeric"] },
  { kind: "treemap", label: "Treemap", goal: "composition", description: "Hiérarchie représentée par des surfaces.", bestFor: "Répartition de grands portefeuilles.", capabilities: ["hierarchy", "category", "numeric"] },
  { kind: "histogram", label: "Histogramme", goal: "distribution", description: "Fréquence de valeurs dans des intervalles.", bestFor: "Distribution des montants ou des délais.", capabilities: ["numeric"] },
  { kind: "gauge", label: "Jauge", goal: "performance", description: "Progression vers une cible définie.", bestFor: "Objectifs, budgets et taux d'avancement.", capabilities: ["numeric"] },
  { kind: "kpi", label: "Indicateur clé", goal: "performance", description: "Valeur principale, évolution et contexte.", bestFor: "Indicateurs exécutifs et alertes.", capabilities: ["numeric"] },
  { kind: "table", label: "Tableau de données", goal: "detail", description: "Valeurs exactes, triables et lisibles.", bestFor: "Contrôle, rapprochement et export.", capabilities: ["category", "numeric", "multi-series"] },
];

export const chartPaletteIds = ["pactora", "mineral", "forest", "earth", "monochrome", "contrast"] as const;
export type ChartPaletteId = typeof chartPaletteIds[number];

export const chartPalettes: Record<ChartPaletteId, string[]> = {
  pactora: ["#c9343a", "#b57935", "#28665a", "#526d9b", "#9a6b88", "#747b82"],
  mineral: ["#a84d3d", "#c18b58", "#627d75", "#71839a", "#a8a18e", "#54595f"],
  forest: ["#1f5a45", "#63856a", "#9ab08a", "#b88c54", "#667b8e", "#3d4742"],
  earth: ["#9a4b36", "#c47d4d", "#d4ad79", "#75846d", "#5b6873", "#343a40"],
  monochrome: ["#20242a", "#555d66", "#838b94", "#aab0b7", "#c8cdd2", "#e0e3e6"],
  contrast: ["#b51f32", "#176b87", "#8b5a13", "#315d3d", "#6b4d8e", "#55585c"],
};

export const visualizationConfigSchema = z.object({
  title: z.string().trim().min(1).max(120),
  subtitle: z.string().trim().max(240).default(""),
  kind: z.enum(chartKinds),
  goal: z.enum(chartGoals),
  palette: z.enum(chartPaletteIds).default("pactora"),
  style: z.enum(["clean", "editorial", "soft", "bold", "technical"]).default("clean"),
  lineInterpolation: z.enum(["straight", "smooth", "step"]).default("smooth"),
  showLegend: z.boolean().default(true),
  showGrid: z.boolean().default(true),
  showLabels: z.boolean().default(true),
  showValues: z.boolean().default(true),
  showTrend: z.boolean().default(false),
  animate: z.boolean().default(false),
  period: z.enum(["3m", "6m", "12m", "24m"]).default("12m"),
  comparison: z.enum(["none", "previous_period", "previous_year", "target"]).default("none"),
  target: z.number().finite().positive().max(1_000_000_000_000).optional(),
});
export type VisualizationConfig = z.infer<typeof visualizationConfigSchema>;

export const visualizationPointSchema = z.object({
  label: z.string().trim().min(1).max(80),
  value: z.number().finite(),
  series: z.string().trim().max(60).optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  size: z.number().finite().nonnegative().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});
export type VisualizationPoint = z.infer<typeof visualizationPointSchema>;

export function normalizeVisualizationPoints(input: unknown): VisualizationPoint[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 2000).flatMap((item) => {
    const parsed = visualizationPointSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

export function suggestChartKinds(goal: ChartGoal): ChartKind[] {
  const suggestions: Record<ChartGoal, ChartKind[]> = {
    trend: ["line", "area", "stacked_area", "column", "table"],
    comparison: ["bar", "column", "stacked_bar", "radar", "table"],
    composition: ["donut", "pie", "stacked_bar", "stacked_area", "treemap"],
    distribution: ["histogram", "heatmap", "scatter", "table"],
    relationship: ["scatter", "bubble", "heatmap"],
    flow: ["funnel", "waterfall", "stacked_bar"],
    performance: ["kpi", "gauge", "waterfall", "line"],
    detail: ["table", "bar", "heatmap"],
  };
  return suggestions[goal];
}

export function getChartDefinition(kind: ChartKind): ChartDefinition {
  return chartCatalog.find((item) => item.kind === kind) ?? chartCatalog[0];
}

export function buildHistogramBins(values: number[], maximumBins = 8): Array<{ start: number; end: number; count: number }> {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return [];
  const minimum = Math.min(...clean);
  const maximum = Math.max(...clean);
  const span = maximum - minimum;
  const binCount = span === 0 ? 1 : Math.max(1, Math.min(12, Math.floor(maximumBins), Math.ceil(Math.sqrt(clean.length))));
  const bins = Array.from({ length: binCount }, (_, index) => ({
    start: minimum + (span * index) / binCount,
    end: minimum + (span * (index + 1)) / binCount,
    count: 0,
  }));
  for (const value of clean) {
    const index = span === 0 ? 0 : Math.min(binCount - 1, Math.floor(((value - minimum) / span) * binCount));
    bins[index].count += 1;
  }
  return bins;
}

export function formatChartValue(value: number, locale = "fr-FR", currency?: string): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 2,
    ...(currency ? { style: "currency", currency } : {}),
  }).format(value);
}

export function buildMonthlyBuckets<T extends { date: string; value: number }>(
  rows: T[],
  from: string,
  to: string,
): Array<{ label: string; value: number; key: string }> {
  const start = new Date(`${from.slice(0, 7)}-01T00:00:00.000Z`);
  const end = new Date(`${to.slice(0, 7)}-01T00:00:00.000Z`);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) return [];
  const buckets: Array<{ label: string; value: number; key: string }> = [];
  const cursor = new Date(start);
  while (cursor <= end && buckets.length < 36) {
    const key = cursor.toISOString().slice(0, 7);
    buckets.push({ key, label: new Intl.DateTimeFormat("fr-FR", { month: "short", timeZone: "UTC" }).format(cursor).replace(".", ""), value: 0 });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const row of rows) {
    const bucket = byKey.get(row.date.slice(0, 7));
    if (bucket && Number.isFinite(row.value)) bucket.value += row.value;
  }
  return buckets;
}
