import { describe, expect, it } from "vitest";
import { isValidIsoDate, isWorkflowPayloadWithinLimit, validateWorkflowDiagram } from "./workflow-validation";

const valid = {
  name: "Validation des factures",
  layoutDirection: "DOWN",
  globalVariables: { currency: "XOF" },
  nodes: [
    { id: "start", type: "pactora-trigger", position: { x: 0, y: 0 }, data: { event: "invoice.paid" } },
    { id: "notify", type: "pactora-notification", position: { x: 0, y: 120 }, data: { message: "Facture payée" } },
  ],
  edges: [{ id: "e1", source: "start", target: "notify" }],
};

describe("workflow diagram validation", () => {
  it("accepts a bounded workflow with connected nodes", () => {
    expect(validateWorkflowDiagram(valid)).toBe(true);
  });

  it("rejects duplicate node identifiers", () => {
    const invalid = structuredClone(valid);
    invalid.nodes[1].id = "start";
    expect(validateWorkflowDiagram(invalid)).toBe(false);
  });

  it("rejects edges that point to missing nodes", () => {
    const invalid = structuredClone(valid);
    invalid.edges[0].target = "missing";
    expect(validateWorkflowDiagram(invalid)).toBe(false);
  });

  it("rejects malformed node positions and oversized graphs", () => {
    const invalid = structuredClone(valid);
    invalid.nodes[0].position.x = Number.NaN;
    expect(validateWorkflowDiagram(invalid)).toBe(false);
    expect(validateWorkflowDiagram({ ...valid, nodes: Array.from({ length: 251 }, (_, i) => ({ id: String(i), type: "node" })), edges: [] })).toBe(false);
  });

  it("rejects unsafe nested keys and excessive nesting", () => {
    expect(validateWorkflowDiagram({ ...valid, globalVariables: JSON.parse('{"__proto__":{"polluted":true}}') })).toBe(false);
    let nested: unknown = "deep";
    for (let i = 0; i < 14; i++) nested = { child: nested };
    expect(validateWorkflowDiagram({ ...valid, globalVariables: { nested } })).toBe(false);
  });

  it("checks the actual UTF-8 payload size", () => {
    expect(isWorkflowPayloadWithinLimit("PACTORA")).toBe(true);
    expect(isWorkflowPayloadWithinLimit("é".repeat(600_000))).toBe(false);
  });
});

describe("ISO calendar date validation", () => {
  it("accepts real calendar dates including leap days", () => {
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-12-24")).toBe(true);
  });

  it("rejects impossible dates and non-date values", () => {
    expect(isValidIsoDate("2025-02-29")).toBe(false);
    expect(isValidIsoDate("2025-02-31")).toBe(false);
    expect(isValidIsoDate("24-12-2026")).toBe(false);
    expect(isValidIsoDate(null)).toBe(false);
  });
});
