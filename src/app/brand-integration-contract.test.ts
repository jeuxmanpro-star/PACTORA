import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pdfEditor = readFileSync(new URL("./app/[organizationId]/pdf-tools/editor/pdf-editor-tool.tsx", import.meta.url), "utf8");
const workflowEditor = readFileSync(new URL("./app/[organizationId]/automations/[workflowId]/workflow-editor-canvas.tsx", import.meta.url), "utf8");
const brandStyles = readFileSync(new URL("./pactora-brand-unification.css", import.meta.url), "utf8");

describe("cohérence de la direction artistique PACTORA", () => {
  it("applique la palette violet-bleu à l’éditeur PDF intégré", () => {
    expect(pdfEditor).toContain('accent: "#572bf2"');
    expect(pdfEditor).toContain('hover: "rgba(87,43,242,.08)"');
    expect(pdfEditor).toContain('hover: "rgba(116,40,247,.16)"');
    expect(pdfEditor).not.toContain("#a9363d");
    expect(pdfEditor).not.toContain("169,54,61");
  });

  it("garde les nœuds de scénarios dans la palette officielle", () => {
    expect(workflowEditor).toContain('accent: "violet"');
    expect(workflowEditor).toContain('accent: "blue"');
    expect(workflowEditor).not.toContain('accent: "green"');
    expect(workflowEditor).not.toContain('accent: "orange"');
  });
});


describe("palette de marque finale et cascade", () => {
  it("utilise les trois couleurs officielles", () => {
    expect(brandStyles).toContain("--pactora-violet:#7428f7");
    expect(brandStyles).toContain("--pactora-indigo:#572bf2");
    expect(brandStyles).toContain("--pactora-blue:#0550e8");
    expect(brandStyles).not.toContain("--pactora-violet:#a92730");
    expect(brandStyles).not.toContain("--pactora-blue:#861e27");
  });
  it("fait suivre les alias historiques et les surfaces du workspace à la marque", () => {
    expect(brandStyles).toContain("--red:var(--pactora-violet)");
    expect(brandStyles).toContain("--home-accent:var(--pactora-violet)");
    expect(brandStyles).toContain("rgba(87,43,242,.055)");
    expect(brandStyles).toContain("rgba(185,166,255,.09)");
  });
});
