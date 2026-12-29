import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PactoraWaterfallChart, PactoraFunnelChart, PactoraHeatmap, PactoraTreemap,
  PactoraSankey, PactoraTimeline, PactoraSparkline, PactoraProgressRing, PactoraChartState,
} from "./chart-suite";

describe("PACTORA advanced chart suite", () => {
  it("keeps exact waterfall values available in a semantic table", () => {
    const html = renderToStaticMarkup(createElement(PactoraWaterfallChart, {
      ariaLabel: "Compte de résultat",
      items: [{ label: "Ventes", value: 1200, total: true }, { label: "Charges", value: -450 }, { label: "Net", value: 750, total: true }],
    }));
    expect(html).toContain("Compte de résultat");
    expect(html).toContain("Ventes");
    expect(html).toContain("-450");
    expect(html).toContain("750");
  });

  it("renders a funnel without division by zero", () => {
    const html = renderToStaticMarkup(createElement(PactoraFunnelChart, {
      ariaLabel: "Conversion",
      stages: [{ label: "Devis", value: 0 }, { label: "Factures", value: 0 }],
    }));
    expect(html).toContain("Conversion");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("sizes heatmap columns to the supplied data", () => {
    const html = renderToStaticMarkup(createElement(PactoraHeatmap, {
      ariaLabel: "Activité",
      rows: ["Lun.", "Mar."],
      columns: ["S1", "S2", "S3"],
      values: [[1, 2, 3], [4, 5, 6]],
    }));
    expect(html).toContain("--pc-columns:3");
    expect(html).toContain("S3");
  });

  it("handles empty and zero-valued treemaps", () => {
    const html = renderToStaticMarkup(createElement(PactoraTreemap, {
      ariaLabel: "Répartition",
      items: [{ label: "Vide", value: 0 }],
    }));
    expect(html).toContain("Répartition");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("scales Sankey nodes and preserves flow values", () => {
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux",
      height: 240,
      nodes: [{ id: "a", label: "Entrée", column: 0 }, { id: "b", label: "Sortie", column: 1 }],
      links: [{ source: "a", target: "b", value: 250000 }],
    }));
    expect(html).toContain("Entrée");
    expect(html).toContain("250\\u202f000");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("renders chronology and an accessible progress ring", () => {
    const timeline = renderToStaticMarkup(createElement(PactoraTimeline, {
      ariaLabel: "Historique",
      items: [{ id: "a", date: "09:00", title: "Facture créée" }],
    }));
    const ring = renderToStaticMarkup(createElement(PactoraProgressRing, { value: 1.12 }));
    expect(timeline).toContain("Facture créée");
    expect(ring).toContain('aria-valuenow="100"');
    expect(ring).toContain('aria-valuetext="112 %"');
  });

  it("handles a flat sparkline and exposes explicit chart states", () => {
    const spark = renderToStaticMarkup(createElement(PactoraSparkline, { values: [4, 4, 4] }));
    const empty = renderToStaticMarkup(createElement(PactoraChartState, { state: "empty" }));
    expect(spark).toContain("M0,4L50,4L100,4");
    expect(empty).toContain("Aucune donnée à afficher");
  });
});
