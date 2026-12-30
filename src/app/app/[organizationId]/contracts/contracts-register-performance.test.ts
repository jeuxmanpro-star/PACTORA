import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const register = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const dossier = readFileSync(new URL("./[contractId]/page.tsx", import.meta.url), "utf8");

describe("contract register stays lightweight", () => {
  it("keeps detailed evidence, approval and obligation workflows in the contract dossier", () => {
    expect(register).toContain('import { ContractCreateForm, ContractStatusForm } from "../contract-forms"');
    expect(register).not.toContain("ContractEvidenceForm");
    expect(register).not.toContain("ContractApprovalRequestForm");
    expect(register).not.toContain("ContractApprovalDecisionForm");
    expect(register).not.toContain("ObligationStatusForm");

    expect(dossier).toContain("ContractEvidenceForm");
    expect(dossier).toContain("ContractApprovalRequestForm");
    expect(dossier).toContain("ContractApprovalDecisionForm");
    expect(dossier).toContain("ObligationStatusForm");
    expect(dossier).toContain(".range(from(ep),to(ep))");
  });

  it("loads graph data only for the contracts visible in the current register page", () => {
    expect(register).toContain("const graphContractIds=contractRows.slice(0,12).map(contract=>contract.id)");
    expect(register).toContain('.in("contract_id",graphContractIds)');
    expect(register).toContain('select("id,contract_id,title,status,due_date")');
    expect(register).toContain('select("id,contract_id,obligation_id,label,document_id")');
  });

  it("does not fetch dossier-only approval and document-version data in the register", () => {
    expect(register).not.toContain('from("contract_approvals")');
    expect(register).not.toContain('from("documents")');
    expect(register).not.toContain('from("document_versions")');
    expect(register).toContain("Ouvrir le dossier complet");
    expect(register).toContain("obligations, preuves, approbations et historique");
  });
});
