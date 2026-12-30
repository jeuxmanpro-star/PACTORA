export type AccordContract = {
  id: string;
  contract_number: string;
  title: string;
  counterparty_name: string;
  status: string;
};
export type AccordObligation = {
  id: string;
  contract_id: string;
  title: string;
  status: string;
  due_date: string | null;
};
export type AccordEvidence = {
  id: string;
  contract_id: string;
  obligation_id: string | null;
  label: string;
  document_id: string | null;
};
export type AccordGraphNode = {
  id: string;
  kind: "contract" | "obligation" | "evidence";
  label: string;
  detail: string;
  href: string;
  x: number;
  y: number;
};
export type AccordGraphEdge = { id: string; from: string; to: string };
export type AccordGraph = {
  nodes: AccordGraphNode[];
  edges: AccordGraphEdge[];
  contractCount: number;
  obligationCount: number;
  evidenceCount: number;
  omittedContracts: number;
  omittedObligations: number;
  omittedEvidence: number;
};

const MAX_CONTRACTS = 12;
const MAX_OBLIGATIONS_PER_CONTRACT = 4;
const MAX_EVIDENCE_PER_PARENT = 2;

export function buildAccordGraph(
  organizationId: string,
  contracts: AccordContract[],
  obligations: AccordObligation[],
  evidence: AccordEvidence[],
): AccordGraph {
  const selectedContracts = contracts.slice(0, MAX_CONTRACTS);
  const nodes: AccordGraphNode[] = [];
  const edges: AccordGraphEdge[] = [];
  let includedObligations = 0;
  let includedEvidence = 0;

  selectedContracts.forEach((contract, contractIndex) => {
    const baseY = contractIndex * 430;
    const contractNodeId = `contract:${contract.id}`;
    nodes.push({
      id: contractNodeId, kind: "contract",
      label: contract.title, detail: `${contract.contract_number} · ${contract.counterparty_name}`,
      href: `/app/${organizationId}/contracts/${contract.id}`, x: 140, y: baseY + 92,
    });

    const contractObligations = obligations
      .filter((item) => item.contract_id === contract.id)
      .slice(0, MAX_OBLIGATIONS_PER_CONTRACT);
    const obligationNodeIds = new Map<string, string>();

    contractObligations.forEach((obligation, obligationIndex) => {
      const nodeId = `obligation:${obligation.id}`;
      const y = baseY + 38 + obligationIndex * 44;
      obligationNodeIds.set(obligation.id, nodeId);
      nodes.push({
        id: nodeId, kind: "obligation", label: obligation.title,
        detail: [obligation.status === "fulfilled" ? "Réalisée" : obligation.status === "in_progress" ? "En cours" : "À suivre", obligation.due_date].filter(Boolean).join(" · "),
        href: `/app/${organizationId}/contracts/${contract.id}#obligation-${obligation.id}`, x: 500, y,
      });
      edges.push({ id: `${contractNodeId}->${nodeId}`, from: contractNodeId, to: nodeId });
      includedObligations += 1;
    });

    const contractEvidence = evidence.filter((item) => item.contract_id === contract.id);
    const evidenceByParent = new Map<string, AccordEvidence[]>();
    for (const item of contractEvidence) {
      const parent = item.obligation_id && obligationNodeIds.has(item.obligation_id)
        ? obligationNodeIds.get(item.obligation_id)!
        : contractNodeId;
      evidenceByParent.set(parent, [...(evidenceByParent.get(parent) ?? []), item]);
    }

    let contractEvidenceIndex = 0;
    for (const [parentId, items] of evidenceByParent) {
      items.slice(0, MAX_EVIDENCE_PER_PARENT).forEach((item) => {
        const parent = nodes.find((node) => node.id === parentId)!;
        const nodeId = `evidence:${item.id}`;
        const y = baseY + 40 + contractEvidenceIndex * 36;
        contractEvidenceIndex += 1;
        nodes.push({
          id: nodeId, kind: "evidence", label: item.label,
          detail: item.document_id ? "Document lié" : "Preuve enregistrée",
          href: item.document_id
            ? `/app/${organizationId}/files/${item.document_id}`
            : `/app/${organizationId}/contracts/${contract.id}`,
          x: 860, y,
        });
        edges.push({ id: `${parentId}->${nodeId}`, from: parentId, to: nodeId });
        includedEvidence += 1;
      });
    }
  });

  return {
    nodes, edges,
    contractCount: selectedContracts.length,
    obligationCount: includedObligations,
    evidenceCount: includedEvidence,
    omittedContracts: Math.max(0, contracts.length - selectedContracts.length),
    omittedObligations: Math.max(0, obligations.length - includedObligations),
    omittedEvidence: Math.max(0, evidence.length - includedEvidence),
  };
}
