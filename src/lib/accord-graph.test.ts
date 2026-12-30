import { describe, expect, it } from "vitest";
import { buildAccordGraph } from "./accord-graph";

const contracts = [{ id: "c1", contract_number: "CTR-001", title: "Maintenance", counterparty_name: "Acme", status: "active" }];
const obligations = [
  { id: "o1", contract_id: "c1", title: "Livrer le rapport", status: "open", due_date: "2027-01-15" },
];
const evidence = [
  { id: "e1", contract_id: "c1", obligation_id: "o1", label: "Rapport signé", document_id: "d1" },
];

describe("PACTORA Accord Graph", () => {
  it("links a contract to its obligations and their documentary evidence", () => {
    const graph = buildAccordGraph("org-1", contracts, obligations, evidence);
    expect(graph.nodes.map((node) => node.kind)).toEqual(["contract", "obligation", "evidence"]);
    expect(graph.edges).toEqual([
      { id: "contract:c1->obligation:o1", from: "contract:c1", to: "obligation:o1" },
      { id: "obligation:o1->evidence:e1", from: "obligation:o1", to: "evidence:e1" },
    ]);
    expect(graph.nodes[2].href).toBe("/app/org-1/files/d1");
  });

  it("caps graph density and reports omitted records instead of silently implying completeness", () => {
    const manyContracts = Array.from({ length: 14 }, (_, index) => ({
      id: `c${index}`, contract_number: `CTR-${index}`, title: `Contrat ${index}`,
      counterparty_name: "Client", status: "active",
    }));
    const graph = buildAccordGraph("org-1", manyContracts, [], []);
    expect(graph.contractCount).toBe(12);
    expect(graph.omittedContracts).toBe(2);
  });

  it("keeps evidence attached to the contract when its obligation is outside the displayed subset", () => {
    const graph = buildAccordGraph("org-1", contracts, [], [
      { id: "e2", contract_id: "c1", obligation_id: "missing", label: "Annexe", document_id: null },
    ]);
    expect(graph.edges).toEqual([
      { id: "contract:c1->evidence:e2", from: "contract:c1", to: "evidence:e2" },
    ]);
  });

  it.each([
    ["open", "À faire"],
    ["in_progress", "En cours"],
    ["fulfilled", "Réalisée"],
    ["waived", "Levée"],
    ["cancelled", "Annulée"],
    ["future_status", "Statut non reconnu"],
  ])("labels the %s obligation state accurately", (status, expected) => {
    const graph = buildAccordGraph("org-1", contracts, [
      { ...obligations[0], status },
    ], []);
    expect(graph.nodes.find((node) => node.kind === "obligation")?.detail).toBe(
      `${expected} · 2027-01-15`,
    );
  });

  it("bounds obligations and evidence per relationship and reports every omitted record", () => {
    const manyObligations = Array.from({ length: 5 }, (_, index) => ({
      id: `o${index + 1}`, contract_id: "c1", title: `Obligation ${index + 1}`,
      status: "open", due_date: null,
    }));
    const manyEvidence = [
      { id: "e1", contract_id: "c1", obligation_id: "o1", label: "Preuve 1", document_id: null },
      { id: "e2", contract_id: "c1", obligation_id: "o1", label: "Preuve 2", document_id: null },
      { id: "e3", contract_id: "c1", obligation_id: "o1", label: "Preuve 3", document_id: null },
      { id: "e4", contract_id: "c1", obligation_id: "o5", label: "Preuve hors vue", document_id: null },
    ];
    const graph = buildAccordGraph("org-1", contracts, manyObligations, manyEvidence);
    expect(graph.obligationCount).toBe(4);
    expect(graph.omittedObligations).toBe(1);
    expect(graph.evidenceCount).toBe(3);
    expect(graph.omittedEvidence).toBe(1);
  });

  it("keeps nodes in each visual column from overlapping at maximum graph density", () => {
    const denseContracts = Array.from({ length: 3 }, (_, contractIndex) => ({
      id: `dense-${contractIndex}`, contract_number: `CTR-${contractIndex}`, title: `Contrat ${contractIndex}`,
      counterparty_name: "Client", status: "active",
    }));
    const denseObligations = denseContracts.flatMap((contract) => Array.from({ length: 4 }, (_, index) => ({
      id: `${contract.id}-o${index}`, contract_id: contract.id, title: `Obligation ${index}`,
      status: "open", due_date: null,
    })));
    const denseEvidence = denseContracts.flatMap((contract) => [
      ...Array.from({ length: 2 }, (_, index) => ({
        id: `${contract.id}-root-e${index}`, contract_id: contract.id, obligation_id: null,
        label: `Preuve contrat ${index}`, document_id: null,
      })),
      ...denseObligations.filter((item) => item.contract_id === contract.id).flatMap((obligation) => Array.from({ length: 2 }, (_, index) => ({
        id: `${obligation.id}-e${index}`, contract_id: contract.id, obligation_id: obligation.id,
        label: `Preuve ${index}`, document_id: null,
      }))),
    ]);
    const graph = buildAccordGraph("org-1", denseContracts, denseObligations, denseEvidence);
    for (const kind of ["contract", "obligation", "evidence"] as const) {
      const positions = graph.nodes.filter((node) => node.kind === kind).map((node) => node.y).sort((a, b) => a - b);
      for (let index = 1; index < positions.length; index += 1) {
        expect(positions[index] - positions[index - 1]).toBeGreaterThanOrEqual(76);
      }
    }
  });
});
