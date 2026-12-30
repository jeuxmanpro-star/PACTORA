"use client";

import type { AccordGraph, AccordGraphNode } from "@/lib/accord-graph";
import styles from "./accord-graph.module.css";

const kindLabels: Record<AccordGraphNode["kind"], string> = {
  contract: "CONTRAT",
  obligation: "OBLIGATION",
  evidence: "PREUVE",
};

function compact(value: string, limit: number) {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > limit ? clean.slice(0, limit - 1).trimEnd() + "…" : clean;
}

export function AccordGraphView({ graph }: { graph: AccordGraph }) {
  const height = Math.max(230, ...graph.nodes.map((node) => node.y + 66));
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));

  return (
    <section className={styles.section} aria-labelledby="accord-graph-title">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>PACTORA ACCORD GRAPH</p>
          <h2 id="accord-graph-title">La carte de vos engagements</h2>
          <p className={styles.description}>
            Visualisez le lien entre chaque contrat, ses obligations et les preuves qui documentent leur réalisation.
          </p>
        </div>
        <div className={styles.legend} aria-label="Légende du graphe">
          <span><i className={styles.contractDot} /> Contrat</span>
          <span><i className={styles.obligationDot} /> Obligation</span>
          <span><i className={styles.evidenceDot} /> Preuve</span>
        </div>
      </header>

      <div className={styles.metrics} aria-label="Éléments représentés">
        <div><strong>{graph.contractCount}</strong><span>contrats</span></div>
        <div><strong>{graph.obligationCount}</strong><span>obligations</span></div>
        <div><strong>{graph.evidenceCount}</strong><span>preuves</span></div>
      </div>

      {graph.nodes.length === 0 ? (
        <div className={styles.empty}>
          <strong>Votre carte d’engagements apparaîtra ici.</strong>
          <span>Ajoutez un contrat, une obligation ou une preuve pour commencer à relier les éléments.</span>
        </div>
      ) : (
        <div className={styles.viewport} role="region" aria-label="Carte navigable des contrats, obligations et preuves" tabIndex={0}>
          <svg
            className={styles.canvas}
            viewBox={`0 0 1040 ${height}`}
            role="group"
            aria-labelledby="accord-graph-svg-title accord-graph-svg-description"
          >
            <title id="accord-graph-svg-title">Relations entre contrats, obligations et preuves</title>
            <desc id="accord-graph-svg-description">
              Chaque carte est un lien vers le dossier source. Les traits relient les obligations à leur contrat et les preuves à leur obligation ou contrat.
            </desc>
            <g className={styles.edges} aria-hidden="true">
              {graph.edges.map((edge) => {
                const from = nodes.get(edge.from);
                const to = nodes.get(edge.to);
                if (!from || !to) return null;
                return (
                  <path
                    key={edge.id}
                    d={`M ${from.x + 130} ${from.y} C ${from.x + 205} ${from.y}, ${to.x - 205} ${to.y}, ${to.x - 130} ${to.y}`}
                  />
                );
              })}
            </g>
            {graph.nodes.map((node) => {
              const left = node.x - 130;
              const top = node.y - 38;
              const tone = node.kind === "contract"
                ? styles.contractNode
                : node.kind === "obligation"
                  ? styles.obligationNode
                  : styles.evidenceNode;
              return (
                <a
                  key={node.id}
                  href={node.href}
                  className={styles.nodeLink}
                  aria-label={`${kindLabels[node.kind]} : ${node.label}. ${node.detail}. Ouvrir le dossier.`}
                >
                  <g className={tone}>
                    <rect x={left} y={top} width="260" height="76" rx="13" />
                    <text className={styles.nodeKind} x={left + 15} y={top + 18}>{kindLabels[node.kind]}</text>
                    <text className={styles.nodeTitle} x={left + 15} y={top + 41}>{compact(node.label, 31)}</text>
                    <text className={styles.nodeDetail} x={left + 15} y={top + 59}>{compact(node.detail, 36)}</text>
                    <text className={styles.nodeArrow} x={left + 239} y={top + 23}>↗</text>
                  </g>
                </a>
              );
            })}
          </svg>
        </div>
      )}

      {(graph.omittedContracts + graph.omittedObligations + graph.omittedEvidence) > 0 ? (
        <p className={styles.note} role="status">
          Vue volontairement condensée : {graph.omittedContracts} contrat(s), {graph.omittedObligations} obligation(s) et {graph.omittedEvidence} preuve(s) supplémentaires ne sont pas dessinés ici. Ouvrez les dossiers pour consulter l’intégralité des éléments.
        </p>
      ) : (
        <p className={styles.note}>Chaque carte ouvre le dossier métier correspondant. Les preuves restent rattachées à leur contrat même lorsqu’une obligation n’est pas affichée.</p>
      )}
    </section>
  );
}
