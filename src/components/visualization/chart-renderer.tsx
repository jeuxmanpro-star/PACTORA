"use client";

import { useId, type ReactNode } from "react";
import {
  chartPalettes, type ChartKind, type ChartPaletteId, type VisualizationPoint,
} from "@/lib/visualization";
import styles from "./chart-renderer.module.css";

export type ChartSeries = { name: string; values: number[] };
export type ChartRendererProps = {
  kind: ChartKind;
  labels: string[];
  series: ChartSeries[];
  palette?: ChartPaletteId;
  showGrid?: boolean;
  showLegend?: boolean;
  showValues?: boolean;
  showLabels?: boolean;
  currency?: string;
  locale?: string;
  target?: number;
  points?: VisualizationPoint[];
  style?: "clean" | "editorial" | "soft" | "bold" | "technical";
  showTrend?: boolean;
  animate?: boolean;
  lineInterpolation?: "straight" | "smooth" | "step";
};

function safeNumber(value: number) { return Number.isFinite(value) ? value : 0; }
function maxOf(series: ChartSeries[]) { return Math.max(1, ...series.flatMap((item) => item.values.map(safeNumber))); }
function polar(cx: number, cy: number, radius: number, angle: number) {
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}
function arcPath(cx: number, cy: number, outer: number, inner: number, start: number, end: number) {
  const a = polar(cx, cy, outer, start), b = polar(cx, cy, outer, end);
  const large = end - start > Math.PI ? 1 : 0;
  if (inner <= 0) return `M ${cx} ${cy} L ${a.x} ${a.y} A ${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} Z`;
  const c = polar(cx, cy, inner, end), d = polar(cx, cy, inner, start);
  return `M ${a.x} ${a.y} A ${outer} ${outer} 0 ${large} 1 ${b.x} ${b.y} L ${c.x} ${c.y} A ${inner} ${inner} 0 ${large} 0 ${d.x} ${d.y} Z`;
}
function number(value: number, locale: string, currency?: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, ...(currency ? { style: "currency", currency } : {}) }).format(value);
}

export function ChartRenderer({
  kind, labels, series, palette = "pactora", showGrid = true, showLegend = true,
  showValues = true, showLabels = true, currency, locale = "fr-FR", target, points = [],
  style = "clean", showTrend = false, animate = false, lineInterpolation = "smooth",
}: ChartRendererProps) {
  const paletteColors = chartPalettes[palette];
  const gradientId = useId().replace(/:/g, "");
  const rows = Math.max(labels.length, 1);
  const values = series.flatMap((item) => item.values.map(safeNumber));
  const maximum = maxOf(series);
  const svg = (children: ReactNode, viewBox = "0 0 760 300") => (
    <svg className={styles.svg} data-style={style} data-animate={animate ? "true" : "false"} viewBox={viewBox} role="img" aria-label={`Visualisation ${kind} : ${labels.join(", ")}`}>
      <title>Graphique {kind}</title><desc>Valeurs de ${labels.length} catégorie(s), réparties en ${series.length} série(s).</desc>
      <defs><linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={paletteColors[0]} stopOpacity=".28"/><stop offset="100%" stopColor={paletteColors[0]} stopOpacity=".015"/></linearGradient></defs>
      {children}
    </svg>
  );
  const legend = showLegend && series.length > 1 ? <div className={styles.legend}>{series.map((item, index) => <span key={item.name}><i style={{ background: paletteColors[index % paletteColors.length] }}/>{item.name}</span>)}</div> : null;
  if (!series.length || !values.length || values.every((value) => value === 0)) {
    return <div className={styles.empty}><span>◌</span><strong>Aucune donnée exploitable</strong><p>Choisissez une autre période ou une autre mesure.</p></div>;
  }

  if (kind === "kpi") {
    const last = series[0].values[series[0].values.length - 1] ?? 0;
    const first = series[0].values[0] ?? 0;
    const delta = first === 0 ? null : ((last - first) / Math.abs(first)) * 100;
    return <div className={styles.kpi}><span>{series[0].name}</span><strong>{number(last, locale, currency)}</strong><small>{delta === null ? "Période observée" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} % depuis le début de la période`}</small>{legend}</div>;
  }

  if (kind === "table") return <div className={styles.tableWrap}><table className={styles.dataTable}><thead><tr><th>Catégorie</th>{series.map((item) => <th key={item.name}>{item.name}</th>)}</tr></thead><tbody>{labels.map((label, index) => <tr key={label}><th>{label}</th>{series.map((item) => <td key={item.name}>{number(item.values[index] ?? 0, locale, currency)}</td>)}</tr>)}</tbody></table></div>;

  if (kind === "pie" || kind === "donut") {
    const data = labels.map((label, index) => ({ label, value: Math.max(0, safeNumber(series[0]?.values[index] ?? 0)), color: paletteColors[index % paletteColors.length] })).filter((item) => item.value > 0);
    const sum = data.reduce((acc, item) => acc + item.value, 0);
    if (!data.length || sum <= 0) return <div className={styles.empty}><span>◇</span><strong>Aucune valeur positive</strong><p>Choisissez une autre source ou une autre période.</p></div>;
    let angle = -Math.PI / 2;
    return <div className={styles.pieLayout}>{svg(<>{data.length === 1 ? <circle cx="380" cy="150" r="118" fill={data[0].color}/> : data.map((item) => {
      const next = angle + (item.value / sum) * Math.PI * 2;
      const path = arcPath(380, 150, 118, kind === "donut" ? 70 : 0, angle, next);
      angle = next;
      return <path key={item.label} d={path} fill={item.color} stroke="var(--chart-surface)" strokeWidth="3"/>;
    })}{kind === "donut" ? <><circle cx="380" cy="150" r="70" fill="var(--chart-surface)"/><text x="380" y="145" textAnchor="middle" className={styles.centerTotal}>{number(sum, locale, currency)}</text><text x="380" y="168" textAnchor="middle" className={styles.centerLabel}>TOTAL</text></> : null}</>)}
      {showLegend ? <div className={styles.pieLegend}>{data.map((item) => <div key={item.label}><i style={{ background: item.color }}/><span>{item.label}</span><strong>{number(item.value, locale, currency)}</strong><small>{((item.value / sum) * 100).toFixed(1)} %</small></div>)}</div> : null}
    </div>;
  }

  if (kind === "gauge") {
    const value = safeNumber(series[0]?.values[series[0].values.length - 1] ?? 0);
    const goal = Math.max(1, target ?? maximum);
    const ratio = Math.max(0, Math.min(1, value / goal));
    const circumference = Math.PI * 210;
    return <div className={styles.gauge}>{svg(<><path d="M 275 220 A 105 105 0 0 1 485 220" fill="none" stroke="var(--chart-grid)" strokeWidth="26" strokeLinecap="round"/><path d="M 275 220 A 105 105 0 0 1 485 220" fill="none" stroke={paletteColors[0]} strokeWidth="26" strokeLinecap="round" strokeDasharray={`${circumference * ratio} ${circumference}`}/><text x="380" y="176" textAnchor="middle" className={styles.gaugeValue}>{number(value, locale, currency)}</text><text x="380" y="205" textAnchor="middle" className={styles.gaugeLabel}>OBJECTIF {number(goal, locale, currency)}</text></>)}</div>;
  }

  if (kind === "scatter" || kind === "bubble") {
    const scatterPoints: VisualizationPoint[] = points.length ? points : labels.map((label, index) => ({ label, value: series[0]?.values[index] ?? 0, x: index, y: series[0]?.values[index] ?? 0, size: 1 }));
    const xMax = Math.max(1, ...scatterPoints.map((point) => point.x ?? 0));
    const yMax = Math.max(1, ...scatterPoints.map((point) => point.y ?? point.value));
    return <>{svg(<>{showGrid ? [0, 1, 2, 3].map((line) => <line key={line} x1="60" x2="730" y1={45 + line * 65} y2={45 + line * 65} className={styles.gridLine}/>) : null}{scatterPoints.map((point, index) => <g key={point.label}><circle cx={70 + ((point.x ?? index) / xMax) * 640} cy={245 - ((point.y ?? point.value) / yMax) * 205} r={kind === "bubble" ? Math.max(5, Math.min(25, (point.size ?? point.value / maximum) * 22)) : 6} fill={point.color ?? paletteColors[index % paletteColors.length]} fillOpacity=".76"/><title>{point.label}: {number(point.value, locale, currency)}</title></g>)}</>)}{legend}</>;
  }

  if (kind === "radar") {
    const dimensions = labels.length;
    const radarSeries = series.slice(0, 5);
    const pointFor = (value: number, index: number) => {
      const angle = -Math.PI / 2 + (index / dimensions) * Math.PI * 2;
      const radius = (Math.max(0, value) / maximum) * 100;
      return polar(380, 150, radius, angle);
    };
    return <>{svg(<>{[25, 50, 75, 100].map((level) => <polygon key={level} points={labels.map((_, index) => { const p = polar(380, 150, level, -Math.PI / 2 + (index / dimensions) * Math.PI * 2); return `${p.x},${p.y}`; }).join(" ")} fill="none" className={styles.gridLine} />)}{radarSeries.map((item, index) => <polygon key={item.name} points={labels.map((_, i) => { const p = pointFor(item.values[i] ?? 0, i); return `${p.x},${p.y}`; }).join(" ")} fill={paletteColors[index % paletteColors.length]} fillOpacity=".12" stroke={paletteColors[index % paletteColors.length]} strokeWidth="2"/>)}{labels.map((label, index) => { const p = polar(380, 150, 118, -Math.PI / 2 + (index / dimensions) * Math.PI * 2); return <text key={label} x={p.x} y={p.y} textAnchor="middle" className={styles.axisLabel}>{label.length > 12 ? label.slice(0, 11) + "…" : label}</text>; })}</>)}{legend}</>;
  }

  if (kind === "heatmap") {
    const cellWidth = 630 / rows;
    const heatSeries = series.slice(0, 12);
    return <>{svg(<>{labels.map((label, col) => <text key={label} x={100 + col * cellWidth + cellWidth / 2} y="22" textAnchor="middle" className={styles.axisLabel}>{label.length > 9 ? label.slice(0, 8) + "…" : label}</text>)}{heatSeries.map((item, row) => <g key={item.name}><text x="5" y={53 + row * 34} className={styles.axisLabel}>{item.name.length > 12 ? item.name.slice(0, 11) + "…" : item.name}</text>{item.values.map((value, col) => <g key={col}><rect x={100 + col * cellWidth} y={35 + row * 34} width={Math.max(4, cellWidth - 4)} height="28" rx="4" fill={paletteColors[0]} fillOpacity={Math.max(.08, safeNumber(value) / maximum)}/><title>{item.name} · {labels[col]} : {number(value, locale, currency)}</title></g>)}</g>)}</>)}{legend}</>;
  }

  if (kind === "funnel") {
    const data = labels.map((label, index) => ({ label, value: Math.max(0, series[0]?.values[index] ?? 0) }));
    return <>{svg(<>{data.map((item, index) => { const width = 590 * item.value / maximum; const x = 380 - width / 2; const y = 28 + index * (238 / rows); return <g key={item.label}><rect x={x} y={y} width={width} height={Math.max(10, 220 / rows - 5)} rx="6" fill={paletteColors[index % paletteColors.length]}/><text x="380" y={y + Math.max(10, 220 / rows - 5) / 2 + 4} textAnchor="middle" className={styles.barValue}>{showValues ? number(item.value, locale, currency) : item.label}</text></g>; })}</>)}{legend}</>;
  }

  if (kind === "treemap") {
    const data = labels.map((label, index) => ({ label, value: Math.max(0, series[0]?.values[index] ?? 0) })).filter((item) => item.value > 0);
    const sum = data.reduce((acc, item) => acc + item.value, 0);
    let x = 40;
    return <>{svg(<>{data.map((item, index) => { const width = 680 * item.value / sum; const rect = <g key={item.label}><rect x={x} y="45" width={Math.max(1, width - 4)} height="190" rx="5" fill={paletteColors[index % paletteColors.length]}/>{width > 60 ? <text x={x + width / 2} y="135" textAnchor="middle" className={styles.barValue}>{item.label}</text> : null}</g>; x += width; return rect; })}</>)}{legend}</>;
  }

  if (kind === "waterfall") {
    let running = 0;
    const data = labels.map((label, index) => { const value = safeNumber(series[0]?.values[index] ?? 0); const start = running; running += value; return { label, value, start, end: running }; });
    const low = Math.min(0, ...data.map((item) => item.start), ...data.map((item) => item.end));
    const high = Math.max(1, ...data.map((item) => item.start), ...data.map((item) => item.end));
    const y = (value: number) => 245 - ((value - low) / (high - low)) * 200;
    return <>{svg(<>{showGrid ? [0, 1, 2, 3].map((line) => <line key={line} x1="55" x2="735" y1={45 + line * 65} y2={45 + line * 65} className={styles.gridLine}/>) : null}{data.map((item, index) => { const x = 65 + index * (660 / rows); const top = Math.min(y(item.start), y(item.end)); const height = Math.max(2, Math.abs(y(item.start) - y(item.end))); return <g key={item.label}><rect x={x} y={top} width={Math.max(8, 52 / rows * 2)} height={height} rx="3" fill={item.value >= 0 ? paletteColors[1] : paletteColors[0]}/><title>{item.label}: {number(item.value, locale, currency)}</title></g>; })}</>)}{legend}</>;
  }

  if (kind === "histogram") {
    const raw = (series[0]?.values ?? []).map(safeNumber);
    const min = Math.min(...raw), max = Math.max(...raw);
    const binCount = Math.max(1, Math.min(8, Math.ceil(Math.sqrt(raw.length))));
    const span = max - min || 1;
    const bins = Array.from({ length: binCount }, (_, index) => ({
      label: number(min + (span * index) / binCount, locale) + "–" + number(min + (span * (index + 1)) / binCount, locale),
      count: 0,
    }));
    raw.forEach((value) => {
      const index = Math.min(binCount - 1, Math.floor(((value - min) / span) * binCount));
      bins[index].count += 1;
    });
    const peak = Math.max(1, ...bins.map((bin) => bin.count));
    return <>{svg(<>{showGrid ? [0, 1, 2, 3].map((line) => <line key={line} x1="55" x2="735" y1={35 + line * 70} y2={35 + line * 70} className={styles.gridLine}/>) : null}{bins.map((bin, index) => {
      const width = 650 / binCount;
      const height = (bin.count / peak) * 205;
      return <g key={bin.label}><rect x={65 + index * width} y={250 - height} width={Math.max(2, width - 2)} height={height} fill={paletteColors[index % paletteColors.length]} rx="3"><title>{bin.label}: {bin.count}</title></rect>{showValues ? <text x={65 + index * width + width / 2} y={242 - height} textAnchor="middle" className={styles.barValue}>{bin.count}</text> : null}{showLabels ? <text x={65 + index * width + width / 2} y="276" textAnchor="middle" className={styles.axisLabel}>{bin.label}</text> : null}</g>;
    })}</>)}{legend}</>;
  }

  if (kind === "line" || kind === "area" || kind === "stacked_area") {
    const plotSeries = series.slice(0, 5);
    const cumulative = labels.map(() => 0);
    const stackedMax = Math.max(1, ...labels.map((_, pointIndex) =>
      plotSeries.reduce((sum, current) => sum + Math.max(0, safeNumber(current.values[pointIndex] ?? 0)), 0)
    ));
    const linePaths = plotSeries.map((item, seriesIndex) => {
      const lower = cumulative.slice();
      const effective = kind === "stacked_area"
        ? item.values.map((value, index) => {
            cumulative[index] += Math.max(0, safeNumber(value));
            return cumulative[index];
          })
        : item.values;
      const upperMax = kind === "stacked_area" ? stackedMax : maximum;
      const toPoint = (value: number, index: number) => ({
        x: 65 + (index / Math.max(1, rows - 1)) * 665,
        y: 245 - (safeNumber(value) / upperMax) * 205,
      });
      const coords = effective.map(toPoint);
      const lowerCoords = lower.map(toPoint);
      const path = (() => {
        if (lineInterpolation === "step") {
          return coords.map((point, index) => index === 0 ? "M " + point.x + " " + point.y : "H " + point.x + " V " + point.y).join(" ");
        }
        if (lineInterpolation === "smooth" && coords.length > 2) {
          return coords.reduce((result, point, index) => {
            if (index === 0) return "M " + point.x + " " + point.y;
            const previous = coords[index - 1];
            const middle = (previous.x + point.x) / 2;
            return result + " C " + middle + " " + previous.y + ", " + middle + " " + point.y + ", " + point.x + " " + point.y;
          }, "");
        }
        return coords.map((point, index) => (index ? "L" : "M") + " " + point.x + " " + point.y).join(" ");
      })();
      const areaPath = kind === "stacked_area"
        ? path + " " + lowerCoords.slice().reverse().map((point) => "L " + point.x + " " + point.y).join(" ") + " Z"
        : path + " L " + (coords[coords.length - 1]?.x ?? 730) + " 250 L " + (coords[0]?.x ?? 65) + " 250 Z";
      return { item, coords, path, areaPath, color: paletteColors[seriesIndex % paletteColors.length] };
    });
    return <>{svg(<>{showGrid ? [0, 1, 2, 3].map((line) => <line key={line} x1="55" x2="735" y1={40 + line * 68} y2={40 + line * 68} className={styles.gridLine} />) : null}{linePaths.map(({ item, coords, path, areaPath, color }) => <g key={item.name}>{kind !== "line" ? <path d={areaPath} fill={kind === "stacked_area" ? color : "url(#" + gradientId + ")"} fillOpacity={kind === "stacked_area" ? .28 : .8} /> : null}<path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{coords.map((point, pointIndex) => <circle key={pointIndex} cx={point.x} cy={point.y} r="4" fill={color}><title>{labels[pointIndex]} · {item.name}: {number(item.values[pointIndex] ?? 0, locale, currency)}</title></circle>)}{plotSeries.length > 1 && coords.length ? <text x={Math.min(720, coords[coords.length - 1].x + 8)} y={coords[coords.length - 1].y - 8} className={styles.axisLabel}>{item.name}</text> : null}</g>)}{showTrend && kind === "line" && plotSeries[0]?.values.length > 1 ? (() => {
        const data = plotSeries[0].values.map((value, index) => ({ x: index, y: safeNumber(value) }));
        const meanX = data.reduce((sum, point) => sum + point.x, 0) / data.length;
        const meanY = data.reduce((sum, point) => sum + point.y, 0) / data.length;
        const denominator = data.reduce((sum, point) => sum + (point.x - meanX) ** 2, 0);
        const slope = denominator === 0 ? 0 : data.reduce((sum, point) => sum + (point.x - meanX) * (point.y - meanY), 0) / denominator;
        const intercept = meanY - slope * meanX;
        const first = 245 - ((intercept) / maximum) * 205;
        const lastValue = intercept + slope * (data.length - 1);
        const last = 245 - (lastValue / maximum) * 205;
        return <path d={`M 65 ${first} L 730 ${last}`} fill="none" stroke={paletteColors[5]} strokeWidth="2" strokeDasharray="7 6"><title>Tendance linéaire</title></path>;
      })() : null}</>)}{legend}</>;
  }

  if (["bar", "column", "stacked_bar", "stacked_column", "histogram"].includes(kind)) {
    const horizontal = kind === "bar" || kind === "stacked_bar";
    const stacked = kind === "stacked_bar" || kind === "stacked_column";
    const columns = series.slice(0, 5);
    const maxStack = Math.max(1, ...labels.map((_, i) => columns.reduce((sum, item) => sum + Math.max(0, item.values[i] ?? 0), 0)));
    const maxValue = stacked ? maxStack : maximum;
    return <>{svg(<>{showGrid ? [0, 1, 2, 3].map((line) => horizontal ? <line key={line} x1={65 + line * 215} x2={65 + line * 215} y1="25" y2="265" className={styles.gridLine}/> : <line key={line} x1="55" x2="735" y1={35 + line * 70} y2={35 + line * 70} className={styles.gridLine}/>) : null}{labels.map((label, index) => {
      const groupHeight = horizontal ? 230 / rows : 210 / rows;
      const groupWidth = horizontal ? 650 : 660 / rows;
      let stack = 0;
      return <g key={label}>{columns.map((item, seriesIndex) => {
        const value = Math.max(0, safeNumber(item.values[index] ?? 0));
        const length = (value / maxValue) * (horizontal ? groupWidth : groupHeight);
        const offset = stacked ? stack : seriesIndex * (groupWidth / Math.max(1, columns.length));
        if (stacked) stack += length;
        const x = horizontal ? 65 + offset : 65 + index * groupWidth + offset;
        const y = horizontal ? 24 + index * groupHeight + (stacked ? 0 : seriesIndex * (groupHeight / columns.length)) : 250 - (stacked ? stack : length);
        const w = horizontal ? length : Math.max(5, (groupWidth / (stacked ? 1 : columns.length)) - 7);
        const h = horizontal ? Math.max(5, (groupHeight / (stacked ? 1 : columns.length)) - 6) : length;
        return <g key={item.name}><rect x={x} y={y} width={w} height={h} rx="4" fill={paletteColors[seriesIndex % paletteColors.length]}><title>{label} · {item.name}: {number(value, locale, currency)}</title></rect>{showValues && !horizontal && !stacked && <text x={x + w / 2} y={y - 6} textAnchor="middle" className={styles.barValue}>{number(value, locale, currency)}</text>}</g>;
      })}{showLabels ? <text x={horizontal ? 55 : 65 + index * groupWidth + groupWidth / 2} y={horizontal ? 24 + index * groupHeight + groupHeight / 2 + 4 : 276} textAnchor={horizontal ? "end" : "middle"} className={styles.axisLabel}>{label.length > 13 ? label.slice(0, 12) + "…" : label}</text> : null}</g>;
    })}</>)}{legend}</>;
  }

  return <div className={styles.empty}><span>◇</span><strong>Type de visualisation indisponible</strong><p>Choisissez un autre type.</p></div>;
}
