"use client";

import { useMemo, useState } from "react";
import { formatMinorAmount } from "@/lib/money";
import { PactoraSankey } from "@/components/motion/chart-suite";
import { buildCashForecastBuckets, buildCashForecastSankey, ratioPercent } from "@/lib/cash-forecast-math";

type Item = {
  id: string;
  label: string;
  partner: string;
  dueDate: string;
  amountMinor: string;
  direction: "in" | "out";
  currency: string;
};

function dateLabel(date: Date): string {
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function csvCell(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

export function CashForecast({
  items,
  startingBalance,
  currency,
  today,
}: {
  items: Item[];
  startingBalance: string;
  currency: string;
  today: string;
}) {
  const [horizon, setHorizon] = useState(13);
  const [view, setView] = useState<"weekly" | "monthly">("weekly");
  const [inFactor, setInFactor] = useState(100);
  const [outFactor, setOutFactor] = useState(100);
  const [delay, setDelay] = useState(0);

  const buckets = useMemo(
    () => buildCashForecastBuckets({
      items,
      startingBalance,
      today,
      horizonWeeks: horizon,
      view,
      inflowFactor: inFactor,
      outflowFactor: outFactor,
      incomingDelayDays: delay,
    }),
    [items, startingBalance, today, horizon, view, inFactor, outFactor, delay],
  );

  const sankey = useMemo(() => buildCashForecastSankey(startingBalance, buckets), [startingBalance, buckets]);
  const sankeyLinks = useMemo(
    () => sankey?.links.map(({ amount, ...link }) => ({
      ...link,
      displayValue: formatMinorAmount(amount, currency),
    })) ?? [],
    [sankey, currency],
  );

  const starting = BigInt(startingBalance);
  const minimum = buckets.reduce((value, bucket) => bucket.balance < value ? bucket.balance : value, starting);
  const final = buckets.at(-1)?.balance ?? starting;
  const low = buckets.reduce((value, bucket) => bucket.balance < value ? bucket.balance : value, starting);
  const high = buckets.reduce((value, bucket) => bucket.balance > value ? bucket.balance : value, starting);
  const maxFlow = buckets.reduce((value, bucket) => {
    const periodMax = bucket.inflow > bucket.outflow ? bucket.inflow : bucket.outflow;
    return periodMax > value ? periodMax : value;
  }, 0n);

  const balancePoints = buckets.map((bucket, index) => {
    const x = buckets.length === 1 ? 50 : index / (buckets.length - 1) * 100;
    const y = 92 - ratioPercent(bucket.balance, low, high) * 0.78;
    return x + "," + y;
  }).join(" ");

  const exportCsv = () => {
    const rows = [
      ["Période", "Entrées prévues (" + currency + ")", "Sorties prévues (" + currency + ")", "Flux net (" + currency + ")", "Solde projeté (" + currency + ")"],
      ...buckets.map(bucket => [
        bucket.start.toISOString().slice(0, 10) + " – " + bucket.end.toISOString().slice(0, 10),
        formatMinorAmount(bucket.inflow, currency),
        formatMinorAmount(bucket.outflow, currency),
        formatMinorAmount(bucket.inflow - bucket.outflow, currency),
        formatMinorAmount(bucket.balance, currency),
      ]),
    ];
    const csv = String.fromCharCode(0xfeff) + rows.map(row => row.map(csvCell).join(";")).join(String.fromCharCode(13, 10));
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "pactora-prevision-tresorerie.csv";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="forecast-workspace">
      <section className="forecast-controls">
        <div>
          <span className="eyebrow">HORIZON</span>
          <div className="forecast-segments">
            {[4, 13, 26].map(value => (
              <button key={value} className={horizon === value ? "selected" : ""} aria-pressed={horizon === value} onClick={() => setHorizon(value)}>
                {value} semaines
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="eyebrow">GRANULARITÉ</span>
          <div className="forecast-segments">
            <button className={view === "weekly" ? "selected" : ""} aria-pressed={view === "weekly"} onClick={() => setView("weekly")}>Semaines</button>
            <button className={view === "monthly" ? "selected" : ""} aria-pressed={view === "monthly"} onClick={() => setView("monthly")}>Mois</button>
          </div>
        </div>
        <button className="forecast-export" onClick={exportCsv}>Exporter CSV ↓</button>
      </section>

      <section className="forecast-chart-card">
        <div className="forecast-heading">
          <div><p className="eyebrow">TRAJECTOIRE DE LIQUIDITÉ</p><h2>Solde projeté</h2></div>
          <strong>{formatMinorAmount(final, currency)}</strong>
        </div>
        <div className="forecast-chart" style={{ gridTemplateColumns: `repeat(${buckets.length}, minmax(24px, 1fr))` }}>
          {buckets.map(bucket => (
            <div className="forecast-period" key={bucket.key}>
              <div className="forecast-columns">
                <i className="forecast-in" style={{ height: bucket.inflow === 0n || maxFlow === 0n ? 0 : Math.max(2, ratioPercent(bucket.inflow, 0n, maxFlow)) + "%" }} />
                <i className="forecast-out" style={{ height: bucket.outflow === 0n || maxFlow === 0n ? 0 : Math.max(2, ratioPercent(bucket.outflow, 0n, maxFlow)) + "%" }} />
              </div>
              <span>{view === "weekly" ? dateLabel(bucket.start) : bucket.start.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" })}</span>
              <small>{formatMinorAmount(bucket.balance, currency)}</small>
            </div>
          ))}
          <svg className="forecast-balance-line" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Courbe du solde cumulé">
            <polyline points={balancePoints} />
          </svg>
        </div>
        <div className="forecast-legend">
          <span><i className="forecast-in" />Entrées</span>
          <span><i className="forecast-out" />Sorties</span>
          <span><i className="forecast-balance" />Solde cumulé</span>
        </div>
      </section>

      <section className="forecast-chart-card forecast-sankey-card">
        <div className="forecast-heading">
          <div><p className="eyebrow">CIRCULATION DES FONDS</p><h2>Origine et destination de la trésorerie</h2></div>
          <span>Diagramme Sankey</span>
        </div>
        {sankey ? (
          <PactoraSankey
            nodes={sankey.nodes}
            links={sankeyLinks}
            ariaLabel="Flux de trésorerie projetés par origine et destination"
            height={320}
          />
        ) : (
          <p className="forecast-empty-note" role="status">
            Cette vue n’est pas représentable lorsque le solde initial ou final est négatif, ou lorsqu’aucun flux positif n’est disponible.
          </p>
        )}
      </section>

      <section className="forecast-scenario">
        <div>
          <p className="eyebrow">SIMULATION « ET SI… »</p>
          <h2>Testez vos hypothèses</h2>
          <p>Ces réglages modifient uniquement la projection affichée. Rien n’est enregistré dans vos comptes.</p>
        </div>
        <label>Encaissements attendus <b>{inFactor}%</b><input aria-label="Coefficient des encaissements attendus" type="range" min="50" max="120" step="5" value={inFactor} onChange={event => setInFactor(Number(event.target.value))} /></label>
        <label>Décaissements attendus <b>{outFactor}%</b><input aria-label="Coefficient des décaissements attendus" type="range" min="80" max="150" step="5" value={outFactor} onChange={event => setOutFactor(Number(event.target.value))} /></label>
        <label>Retard client simulé <b>{delay} jours</b><input aria-label="Retard simulé des encaissements en jours" type="range" min="0" max="30" step="5" value={delay} onChange={event => setDelay(Number(event.target.value))} /></label>
      </section>

      <section className="forecast-table-card">
        <div className="forecast-heading">
          <div><p className="eyebrow">DÉTAIL PAR PÉRIODE</p><h2>Plan de trésorerie</h2></div>
          <span>{buckets.length} périodes</span>
        </div>
        <div className="forecast-table-wrap">
          <table>
            <thead><tr><th>Période</th><th>Entrées</th><th>Sorties</th><th>Flux net</th><th>Solde de clôture</th></tr></thead>
            <tbody>
              {buckets.map(bucket => (
                <tr key={bucket.key}>
                  <th>{dateLabel(bucket.start)} – {dateLabel(bucket.end)}</th>
                  <td className="forecast-positive">{formatMinorAmount(bucket.inflow, currency)}</td>
                  <td className="forecast-negative">{formatMinorAmount(bucket.outflow, currency)}</td>
                  <td>{formatMinorAmount(bucket.inflow - bucket.outflow, currency)}</td>
                  <td><strong>{formatMinorAmount(bucket.balance, currency)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="forecast-risk">
        <div>
          <p className="eyebrow">ALERTE DE LIQUIDITÉ</p>
          <h3>{minimum < 0n ? "Risque de solde négatif détecté" : "Aucun solde négatif dans ce scénario"}</h3>
          <p>{minimum < 0n
            ? "Le scénario actuel fait passer le solde projeté sous zéro. Réexaminez les échéances, les retards et les décaissements."
            : "Le solde cumulé reste positif sur l’horizon affiché, selon les échéances enregistrées et les hypothèses sélectionnées."}</p>
        </div>
        <strong>{formatMinorAmount(minimum, currency)}<small>Point bas projeté</small></strong>
      </section>
    </div>
  );
}
