import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ActivitySignatureChart } from "./activity-signature-chart";

describe("ActivitySignatureChart", () => {
  it("offers an expandable semantic table with the exact monthly values", () => {
    const html = renderToStaticMarkup(createElement(ActivitySignatureChart, {
      months: [
        { key: "2026-10", label: "oct.", count: 2 },
        { key: "2026-11", label: "nov.", count: 0 },
        { key: "2026-12", label: "déc.", count: 4 },
      ],
      total: 6,
    }));

    expect(html).toContain("Afficher les données du graphique");
    expect(html).toContain("<table");
    expect(html).toContain("Nombre de documents créés par mois");
    expect(html).toContain("<th scope=\"row\">oct.</th><td>2</td>");
    expect(html).toContain("<th scope=\"row\">nov.</th><td>0</td>");
    expect(html).toContain("<th scope=\"row\">déc.</th><td>4</td>");
    expect(html).toContain("Total sur la période");
    expect(html).toContain("<td>6</td>");
  });

  it("keeps the helpful empty state when no documents exist", () => {
    const html = renderToStaticMarkup(createElement(ActivitySignatureChart, {
      months: [],
      total: 0,
    }));

    expect(html).toContain("Votre première activité dessinera ce graphique.");
    expect(html).not.toContain("Afficher les données du graphique");
    expect(html).not.toContain("<table");
  });
});
