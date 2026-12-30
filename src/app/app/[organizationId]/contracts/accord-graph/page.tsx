import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildAccordGraph, type AccordGraphNode } from "@/lib/accord-graph";
import styles from "./accord-graph.module.css";

export const dynamic = "force-dynamic";

const nodeWidth = (node: AccordGraphNode) => node.kind === "contract" ? 250 : node.kind === "obligation" ? 260 : 220;
const nodeColor = (kind: AccordGraphNode["kind"]) =>
  kind === "contract" ? styles.contractNode : kind === "obligation" ? styles.obligationNode : styles.evidenceNode;

export default async function AccordGraphPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const { data: organization, error: organizationError } = await supabase.from("organizations")
    .select("id,name").eq("id", organizationId).maybeSingle();
  if (organizationError || !organization) notFound();

  const { data: contracts, count: contractCount, error: contractsError } = await supabase.from("contracts")
    .select("id,contract_number,title,counterparty_name,status", { count: "exact" })
    .eq("organization_id", organizationId).in("status", ["draft", "active", "completed"])
    .order("updated_at", { ascending: false }).order("id", { ascending: false }).limit(60);

  const contractRows = contracts ?? [];
  const visibleContracts = contractRows.slice(0, 12);
  const contractIds = visibleContracts.map((item) => item.id);
  const [obligationsResult, evidenceResult] = contractIds.length ? await Promise.all([
    supabase.from("contract_obligations")
      .select("id,contract_id,title,status,due_date", { count: "exact" })
      .eq("organization_id", organizationId).in("contract_id", contractIds)
      .order("due_date", { ascending: true, nullsFirst: false }).order("id", { ascending: true }).limit(1000),
    supabase.from("contract_evidence")
      .select("id,contract_id,obligation_id,label,document_id", { count: "exact" })
      .eq("organization_id", organizationId).in("contract_id", contractIds)
      .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1000),
  ]) : [{ data: [], count: 0, error: null }, { data: [], count: 0, error: null }];

  const loadError = contractsError || obligationsResult.error || evidenceResult.error;
  const graph = buildAccordGraph(organizationId, visibleContracts, obligationsResult.data ?? [], evidenceResult.data ?? []);
  const totalContracts = contractCount ?? contractRows.length;
  const totalObligations = obligationsResult.count ?? obligationsResult.data?.length ?? 0;
  const totalEvidence = evidenceResult.count ?? evidenceResult.data?.length ?? 0;
  const maxY = graph.nodes.reduce((max, node) => Math.max(max, node.y), 0);
  const graphHeight = Math.max(220, maxY + 100);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="contracts" canViewAudit={["owner", "admin"].includes(membership.role)} canManageTeam={["owner", "admin"].includes(membership.role)} canManageFinance>
      <main className={`workspace-content ${styles.page}`}>
        <div className={styles.topline}>
          <div><p className={styles.eyebrow}>PACTORA · INTELLIGENCE CONTRACTUELLE</p><h1>Accord Graph</h1><p className={styles.lead}>Visualisez les liens entre vos contrats, leurs obligations et les preuves qui documentent leur exécution.</p></div>
          <Link className={styles.backLink} href={`/app/${organizationId}/contracts`}>← Registre des contrats</Link>
        </div>
        <section className={styles.metrics} aria-label="Indicateurs du graphe">
          <article><span>CONTRATS</span><strong>{totalContracts.toLocaleString("fr-FR")}</strong><small>Engagements suivis</small></article>
          <article><span>OBLIGATIONS</span><strong>{totalObligations.toLocaleString("fr-FR")}</strong><small>Jalons et responsabilités</small></article>
          <article><span>PREUVES</span><strong>{totalEvidence.toLocaleString("fr-FR")}</strong><small>Documents et références liées</small></article>
        </section>
        <section className={styles.graphPanel} aria-labelledby="accord-graph-title">
          <header className={styles.graphHeader}><div><p className={styles.eyebrow}>VUE RELATIONNELLE</p><h2 id="accord-graph-title">La chaîne de confiance</h2></div><div className={styles.legend}><span><i className={styles.contractDot}/>Contrat</span><span><i className={styles.obligationDot}/>Obligation</span><span><i className={styles.evidenceDot}/>Preuve</span></div></header>
          {loadError ? <p className={styles.error} role="alert">Le graphe n’a pas pu charger toutes les données. Réessayez plus tard.</p> : null}
          {!loadError && !graph.nodes.length ? <div className={styles.empty}><strong>Aucun engagement à relier pour le moment.</strong><p>Ajoutez un contrat au registre pour créer votre premier Accord Graph.</p><Link href={`/app/${organizationId}/contracts`}>Créer un contrat ↗</Link></div> : null}
          {!loadError && graph.nodes.length ? <div className={styles.canvas} role="region" aria-label="Graphe des contrats, obligations et preuves. Faites défiler horizontalement sur petit écran.">
            <svg className={styles.svg} viewBox={`0 0 1120 ${graphHeight}`} role="img" aria-labelledby="accord-svg-title accord-svg-desc">
              <title id="accord-svg-title">Accord Graph de {organization.name}</title>
              <desc id="accord-svg-desc">Les contrats sont reliés à leurs obligations, puis aux preuves associées.</desc>
              <g className={styles.edges}>
                {graph.edges.map((edge) => {
                  const from = nodeById.get(edge.from); const to = nodeById.get(edge.to);
                  if (!from || !to) return null;
                  const startX = from.x + nodeWidth(from); const endX = to.x;
                  const midX = (startX + endX) / 2;
                  return <path key={edge.id} d={`M ${startX} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${endX} ${to.y}`} />;
                })}
              </g>
              <g className={styles.nodes}>
                {graph.nodes.map((node) => {
                  const width = nodeWidth(node);
                  return <a key={node.id} href={node.href} className={nodeColor(node.kind)} aria-label={`${node.kind === "contract" ? "Contrat" : node.kind === "obligation" ? "Obligation" : "Preuve"} : ${node.label}. ${node.detail}`}>
                    <rect x={node.x} y={node.y - 25} width={width} height="50" rx="12" />
                    <text x={node.x + 14} y={node.y - 3} className={styles.nodeLabel}>{node.label.length > 29 ? node.label.slice(0, 27) + "…" : node.label}</text>
                    <text x={node.x + 14} y={node.y + 13} className={styles.nodeDetail}>{node.detail.length > 34 ? node.detail.slice(0, 32) + "…" : node.detail}</text>
                    <title>{node.label} — {node.detail}</title>
                  </a>;
                })}
              </g>
            </svg>
          </div> : null}
          <div className={styles.graphFooter}><span>Lecture seule · Accès limité à votre organisation</span><span>12 contrats maximum affichés dans cette vue</span></div>
        </section>
        {(totalContracts > 12 || graph.omittedObligations > 0 || graph.omittedEvidence > 0 || (obligationsResult.data?.length ?? 0) >= 1000 || (evidenceResult.data?.length ?? 0) >= 1000) ? <p className={styles.notice} role="status">Cette visualisation est volontairement limitée pour rester lisible. Elle affiche jusqu’à 12 contrats, 4 obligations par contrat et 2 preuves par relation. Les compteurs ci-dessus représentent les enregistrements accessibles, pas uniquement les nœuds visibles.</p> : null}
        <p className={styles.disclaimer}>Accord Graph est une vue de navigation opérationnelle. Il ne certifie pas à lui seul la validité juridique d’un contrat ni l’authenticité d’une preuve.</p>
      </main>
    </WorkspaceShell>
  );
}
