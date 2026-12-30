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

  it("uses exact formatted monetary labels for Sankey links", () => {
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux de trésorerie",
      nodes: [{ id: "a", label: "Entrée", column: 0 }, { id: "b", label: "Sortie", column: 1 }],
      links: [{ source: "a", target: "b", value: 1000, displayValue: "1 000 XOF" }],
    }));
    expect(html).toContain("1 000 XOF");
  });

  it("scales Sankey nodes and preserves flow values", () => {
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux",
      height: 240,
      nodes: [{ id: "a", label: "Entrée", column: 0 }, { id: "b", label: "Sortie", column: 1 }],
      links: [{ source: "a", target: "b", value: 250000 }],
    }));
    expect(html).toContain("Entrée");
    expect(html).toContain("250 000");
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
    expect(spark).toContain("M0,4 L50,4 L100,4");
    expect(empty).toContain("Aucune donnée à afficher");
  });

  it("renders an explicit empty state instead of a blank chart", () => {
    const emptyWaterfall = renderToStaticMarkup(createElement(PactoraWaterfallChart, { ariaLabel: "Trésorerie", items: [] }));
    const emptySparkline = renderToStaticMarkup(createElement(PactoraSparkline, { values: [] }));
    expect(emptyWaterfall).toContain("Aucune donnée à afficher");
    expect(emptySparkline).toContain("Aucune donnée à afficher");
  });

  it("clamps undersized chart geometry and progress-ring dimensions", () => {
    const waterfall = renderToStaticMarkup(createElement(PactoraWaterfallChart, {
      ariaLabel: "Flux", height: 12, items: [{ label: "Solde", value: 10 }],
    }));
    const ring = renderToStaticMarkup(createElement(PactoraProgressRing, { value: 0.5, size: 8 }));
    expect(waterfall).toContain('viewBox="0 0 1000 120"');
    expect(waterfall).toContain('y1="88" y2="88"');
    expect(ring).toContain('style="width:40px;height:40px"');
    expect(ring).toContain('viewBox="0 0 40 40"');
  });

  it("does not invent a funnel conversion when the previous stage is zero", () => {
    const html = renderToStaticMarkup(createElement(PactoraFunnelChart, {
      ariaLabel: "Conversion", stages: [{ label: "Devis", value: 0 }, { label: "Factures", value: 12 }],
    }));
    expect(html).toContain("—");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("bounds Sankey columns and ignores duplicate node identifiers", () => {
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux borné",
      nodes: [
        { id: "a", label: "Entrée", column: 0 },
        { id: "a", label: "Doublon", column: 1 },
        { id: "b", label: "Colonne excessive", column: 1000000000 },
        { id: "c", label: "Sortie", column: 1 },
      ],
      links: [
        { source: "a", target: "c", value: 10 },
        { source: "a", target: "b", value: 20 },
      ],
    }));
    expect(html).toContain("Entrée");
    expect(html).toContain("Sortie");
    expect(html).not.toContain("Doublon");
    expect(html).not.toContain("Colonne excessive");
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("keeps Sankey labels within the SVG and preserves full labels for inspection", () => {
    const longLabel = "Encaissements internationaux et règlements fournisseurs";
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux de trésorerie",
      nodes: [
        { id: "source", label: "Origine des opérations", column: 0 },
        { id: "middle", label: "Traitement des paiements", column: 1 },
        { id: "target", label: longLabel, column: 2 },
      ],
      links: [
        { source: "source", target: "middle", value: 80 },
        { source: "middle", target: "target", value: 80 },
      ],
    }));
    expect(html).toContain('text-anchor="end"');
    expect(html).toContain("Encaissements internatio…");
    expect(html).toContain("<title>" + longLabel + "</title>");
    expect(html).toContain("textLength=");
  });

  it("ignores invalid Sankey nodes and non-positive links", () => {
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux", nodes: [{ id: "a", label: "Entrée", column: 0 }, { id: "b", label: "Sortie", column: 1 }],
      links: [{ source: "a", target: "b", value: -10 }],
    }));
    expect(html).toContain("Aucune donnée à afficher");
    expect(html).not.toContain("NaN");
  });

  it("caps Sankey node and link counts before rendering SVG and table rows", () => {
    const nodes = Array.from({ length: 122 }, (_, index) => ({
      id: `node-${index}`,
      label: `Nœud ${index}`,
      column: Math.floor(index / 20),
    }));
    const links = Array.from({ length: 250 }, () => ({
      source: "node-0",
      target: "node-20",
      value: 1,
    }));
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Flux avec limites",
      height: 720,
      nodes,
      links,
    }));
    expect(html).toContain("Nœud 119");
    expect(html).not.toContain("Nœud 120");
    expect(html.match(/<g>/g)?.length).toBe(120);
    expect(html.match(/<path\b/g)?.length).toBe(240);
  });

  it("truncates oversized Sankey labels and rejects malformed node identifiers", () => {
    const oversizedLabel = "L".repeat(140);
    const html = renderToStaticMarkup(createElement(PactoraSankey, {
      ariaLabel: "Libellés bornés",
      nodes: [
        { id: "a", label: oversizedLabel, column: 0 },
        { id: "b", label: "Sortie", column: 1 },
        { id: "x".repeat(129), label: "Identifiant trop long", column: 1 },
      ],
      links: [{ source: "a", target: "b", value: 10 }],
    }));
    expect(html).toContain("L".repeat(120));
    expect(html).not.toContain("L".repeat(121));
    expect(html).not.toContain("Identifiant trop long");
  });

});
