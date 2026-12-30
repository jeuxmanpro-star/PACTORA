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
});
