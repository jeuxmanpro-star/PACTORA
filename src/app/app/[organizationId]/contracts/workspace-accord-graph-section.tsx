import { buildAccordGraph, type AccordContract, type AccordObligation, type AccordEvidence } from "@/lib/accord-graph";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { AccordGraphView } from "./accord-graph";

type SupabaseServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function WorkspaceAccordGraphSection({
  supabase,
  organizationId,
  contracts,
}: {
  supabase: SupabaseServerClient;
  organizationId: string;
  contracts: AccordContract[];
}) {
  const graphContracts = contracts.slice(0, 12);
  const graphContractIds = graphContracts.map((contract) => contract.id);
  let obligations: AccordObligation[] = [];
  let evidence: AccordEvidence[] = [];

  if (graphContractIds.length) {
    const [obligationsResult, evidenceResult] = await Promise.all([
      supabase.from("contract_obligations")
        .select("id,contract_id,title,status,due_date")
        .eq("organization_id", organizationId)
        .in("contract_id", graphContractIds)
        .order("due_date", { ascending: true })
        .limit(1000) as unknown as Promise<{ data: AccordObligation[] | null; error: { message: string } | null }>,
      supabase.from("contract_evidence")
        .select("id,contract_id,obligation_id,label,document_id")
        .eq("organization_id", organizationId)
        .in("contract_id", graphContractIds)
        .order("created_at", { ascending: false })
        .limit(1000) as unknown as Promise<{ data: AccordEvidence[] | null; error: { message: string } | null }>,
    ]);

    if (obligationsResult.error || evidenceResult.error) {
      return (
        <section className="workspace-section" aria-labelledby="accord-graph-unavailable-title">
          <p className="eyebrow">PACTORA ACCORD GRAPH</p>
          <h2 id="accord-graph-unavailable-title">La carte de vos engagements</h2>
          <p className="auth-error" role="status">
            La carte relationnelle n&apos;a pas pu être chargée. Le registre et les dossiers individuels restent accessibles.
          </p>
        </section>
      );
    }

    obligations = obligationsResult.data ?? [];
    evidence = evidenceResult.data ?? [];
  }

  const graph = buildAccordGraph(organizationId, graphContracts, obligations, evidence);
  return (
    <>
      <AccordGraphView graph={graph} />
      {(obligations.length === 1000 || evidence.length === 1000) ? (
        <p className="contract-muted" role="status">
          La carte relationnelle utilise un échantillon borné des obligations et preuves des 12 contrats représentés. Ouvrez chaque dossier pour consulter les listes complètes et paginées.
        </p>
      ) : null}
    </>
  );
}
