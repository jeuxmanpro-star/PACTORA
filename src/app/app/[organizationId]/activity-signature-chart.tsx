type ActivityMonth = { key: string; label: string; count: number };

function buildCurve(points: { x: number; y: number }[]) {
  if (points.length < 2) return "";
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x} ${point.y}`;
    const previous = points[index - 1];
    const middle = (previous.x + point.x) / 2;
    return `${path} C ${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`;
  }, "");
}

export function ActivitySignatureChart({ months, total }: { months: ActivityMonth[]; total: number }) {
  const maximum = Math.max(1, ...months.map((month) => month.count));
  const points = months.map((month, index) => ({
    ...month,
    x: 42 + index * 111,
    y: 132 - (month.count / maximum) * 92,
  }));
  const curve = buildCurve(points);
  const area = points.length
    ? `${curve} L ${points[points.length - 1].x} 148 L ${points[0].x} 148 Z`
    : "";

  return (
    <div className="pactora-pulse-chart">
      <div className="pulse-chart-summary">
        <span><i className="pulse-live-mark" /> Documents créés par mois</span>
        <span>Fenêtre glissante · 6 mois</span>
      </div>
      {total === 0 ? (
        <div className="pulse-chart-empty">
          <span className="pulse-empty-mark" aria-hidden="true">↗</span>
          <strong>Votre première activité dessinera cette courbe.</strong>
          <p>Créez un devis ou une facture : votre rythme apparaîtra ici automatiquement.</p>
        </div>
      ) : (
        <>
          <div className="pulse-chart-canvas">
            <div className="pulse-y-axis" aria-hidden="true"><span>{maximum}</span><span>{Math.round(maximum / 2)}</span><span>0</span></div>
            <svg className="pulse-chart-svg" viewBox="0 0 640 166" role="img" aria-label={months.map((month) => `${month.label} : ${month.count} document(s)`).join(", ")}>
              <defs>
                <linearGradient id="pactora-pulse-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--pulse-start)" stopOpacity=".22" />
                  <stop offset="100%" stopColor="var(--pulse-end)" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="pactora-pulse-stroke" x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0%" stopColor="var(--pulse-start)" />
                  <stop offset="100%" stopColor="var(--pulse-end)" />
                </linearGradient>
              </defs>
              <path className="pulse-chart-gridline" d="M42 40H597 M42 86H597 M42 132H597" />
              <path className="pulse-chart-area" d={area} />
              <path className="pulse-chart-line" d={curve} stroke="url(#pactora-pulse-stroke)" />
              {points.map((point) => (
                <g key={point.key}>
                  <circle className="pulse-chart-point-halo" cx={point.x} cy={point.y} r="8" />
                  <circle className="pulse-chart-point" cx={point.x} cy={point.y} r="3.5" />
                </g>
              ))}
            </svg>
          </div>
          <div className="pulse-chart-months">
            {points.map((month) => (
              <div key={month.key}><strong>{month.count}</strong><span>{month.label}</span></div>
            ))}
          </div>
        </>
      )}
      <div className="pulse-chart-footnote"><span>DONNÉES COMPLÈTES DE VOTRE ESPACE</span><span>{total} document(s) observé(s)</span></div>
    </div>
  );
}
