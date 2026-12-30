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
const CONTRACT_ROW_HEIGHT = 960;
const NODE_ROW_GAP = 88;

const obligationStatusLabels: Record<string, string> = {
  open: "À faire",
  in_progress: "En cours",
  fulfilled: "Réalisée",
  waived: "Levée",
  cancelled: "Annulée",
};

export function buildAccordGraph(
  organizationId: string,
  contracts: AccordContract[],
  obligations: AccordObligation[],
  evidence: AccordEvidence[],
): AccordGraph {
  const selectedContracts = contracts.slice(0, MAX_CONTRACTS);
  const nodes: AccordGraphNode[] = [];
  const nodeById = new Map<string, AccordGraphNode>();
  const edges: AccordGraphEdge[] = [];
  const obligationsByContract = new Map<string, AccordObligation[]>();
  const evidenceByContract = new Map<string, AccordEvidence[]>();
  let includedObligations = 0;
  let includedEvidence = 0;

  // Index once: the graph stays predictable even when a workspace has large registers.
  for (const item of obligations) {
    const items = obligationsByContract.get(item.contract_id) ?? [];
    items.push(item);
    obligationsByContract.set(item.contract_id, items);
  }
  for (const item of evidence) {
    const items = evidenceByContract.get(item.contract_id) ?? [];
    items.push(item);
    evidenceByContract.set(item.contract_id, items);
  }

  selectedContracts.forEach((contract, contractIndex) => {
    const baseY = contractIndex * CONTRACT_ROW_HEIGHT;
    const contractNodeId = `contract:${contract.id}`;
    const contractNode: AccordGraphNode = {
      id: contractNodeId, kind: "contract",
      label: contract.title, detail: `${contract.contract_number} · ${contract.counterparty_name}`,
      href: `/app/${organizationId}/contracts/${contract.id}`, x: 140, y: baseY + 520,
    };
    nodes.push(contractNode);
    nodeById.set(contractNodeId, contractNode);

    const contractObligations = (obligationsByContract.get(contract.id) ?? [])
      .slice(0, MAX_OBLIGATIONS_PER_CONTRACT);
    const obligationNodeIds = new Map<string, string>();

    contractObligations.forEach((obligation, obligationIndex) => {
      const nodeId = `obligation:${obligation.id}`;
      const y = baseY + 80 + obligationIndex * 90;
      obligationNodeIds.set(obligation.id, nodeId);
      const obligationNode: AccordGraphNode = {
        id: nodeId, kind: "obligation", label: obligation.title,
        detail: [
          obligationStatusLabels[obligation.status] ?? "Statut non reconnu",
          obligation.due_date,
        ].filter(Boolean).join(" · "),
        href: `/app/${organizationId}/contracts/${contract.id}#obligation-${obligation.id}`,
        x: 500, y,
      };
      nodes.push(obligationNode);
      nodeById.set(nodeId, obligationNode);
      edges.push({ id: `${contractNodeId}->${nodeId}`, from: contractNodeId, to: nodeId });
      includedObligations += 1;
    });

    const evidenceByParent = new Map<string, AccordEvidence[]>();
    for (const item of evidenceByContract.get(contract.id) ?? []) {
      const parent = item.obligation_id && obligationNodeIds.has(item.obligation_id)
        ? obligationNodeIds.get(item.obligation_id)!
        : contractNodeId;
      const items = evidenceByParent.get(parent) ?? [];
      items.push(item);
      evidenceByParent.set(parent, items);
    }

    let contractEvidenceIndex = 0;
    for (const [parentId, items] of evidenceByParent) {
      const parent = nodeById.get(parentId);
      if (!parent) continue;
      items.slice(0, MAX_EVIDENCE_PER_PARENT).forEach((item) => {
        const nodeId = `evidence:${item.id}`;
        const y = baseY + 80 + contractEvidenceIndex * NODE_ROW_GAP;
        contractEvidenceIndex += 1;
        const evidenceNode: AccordGraphNode = {
          id: nodeId, kind: "evidence", label: item.label,
          detail: item.document_id ? "Document lié" : "Preuve enregistrée",
          href: item.document_id
            ? `/app/${organizationId}/files/${item.document_id}`
            : `/app/${organizationId}/contracts/${contract.id}`,
          x: 860, y,
        };
        nodes.push(evidenceNode);
        nodeById.set(nodeId, evidenceNode);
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
