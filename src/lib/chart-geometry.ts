export type ChartKind = "line" | "area" | "bar" | "step";

export interface ChartDatum {
  key: string;
  label: string;
  value: number;
}

export interface ChartPoint extends ChartDatum {
  x: number;
  y: number;
}

export interface ChartBar extends ChartDatum {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ChartGeometry {
  points: ChartPoint[];
  bars: ChartBar[];
  linePath: string;
  areaPath: string;
  baseline: number;
  gridLines: number[];
}

/** Deterministic SVG geometry shared by dashboard charts and future report visualizations. */
export function buildChartGeometry(
  data: ChartDatum[],
  kind: ChartKind,
  width = 640,
  height = 190,
): ChartGeometry {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RangeError("Les dimensions du graphique doivent être positives.");
  }
  if (data.some((item) => !Number.isFinite(item.value) || item.value < 0)) {
    throw new RangeError("Les valeurs du graphique doivent être des nombres positifs ou nuls.");
  }

  const left = 42;
  const right = width - 18;
  const top = 18;
  const bottom = height - 28;
  const plotWidth = Math.max(1, right - left);
  const plotHeight = Math.max(1, bottom - top);
  const maximum = Math.max(1, ...data.map((item) => item.value));
  const step = data.length > 1 ? plotWidth / (data.length - 1) : 0;
  const points: ChartPoint[] = data.map((item, index) => ({
    ...item,
    x: data.length === 1 ? left + plotWidth / 2 : left + index * step,
    y: bottom - (item.value / maximum) * plotHeight,
  }));

  const linePath = points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    if (kind === "step") return `${path} H ${point.x} V ${point.y}`;
    const middle = (previous.x + point.x) / 2;
    return `${path} C ${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`;
  }, "");

  const baseline = bottom;
  const areaPath = points.length
    ? `${linePath} L ${points[points.length - 1].x} ${baseline} L ${points[0].x} ${baseline} Z`
    : "";
  const slotWidth = data.length ? plotWidth / data.length : plotWidth;
  const barWidth = Math.min(54, slotWidth * 0.58);
  const bars = points.map((point, index) => ({
    ...point,
    x: left + index * slotWidth + (slotWidth - barWidth) / 2,
    y: point.y,
    width: barWidth,
    height: Math.max(0, baseline - point.y),
  }));

  return {
    points,
    bars,
    linePath,
    areaPath,
    baseline,
    gridLines: [top, top + plotHeight / 2, bottom],
  };
}
