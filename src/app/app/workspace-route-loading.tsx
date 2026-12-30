import { PactoraMark } from "@/app/pactora-mark";

type LoadingKind = "calendar" | "assistant" | "inbox" | "record";

const copy: Record<LoadingKind, { eyebrow: string; title: string; description: string; status: string }> = {
  calendar: { eyebrow: "ORGANISATION / PLANIFICATION", title: "Agenda", description: "Préparation de vos échéances et événements.", status: "Chargement de l’agenda…" },
  assistant: { eyebrow: "PACTOR-AI / ESPACE CONVERSATIONNEL", title: "Votre copilote", description: "Préparation du contexte autorisé de votre organisation.", status: "Préparation de PACTOR-AI…" },
  inbox: { eyebrow: "ORGANISATION / RETOURS", title: "Retours et suggestions", description: "Chargement de vos retours et de leur suivi.", status: "Chargement des retours…" },
  record: { eyebrow: "ORGANISATION / DOSSIER", title: "Dossier", description: "Chargement des informations et de l’historique du dossier.", status: "Ouverture du dossier…" },
};

export function WorkspaceRouteLoading({ kind }: { kind: LoadingKind }) {
  const content = copy[kind];
  return (
    <main className={"workspace-route-loading workspace-route-loading--" + kind} aria-busy="true">
      <div className="workspace-route-loading-brand"><PactoraMark size={28} /><strong>PACTORA</strong><span>ESPACE DE TRAVAIL</span></div>
      <section className="workspace-route-loading-content" aria-label={content.title}>
        <header className="workspace-route-loading-heading">
          <p className="eyebrow">{content.eyebrow}</p>
          <h1>{content.title}<span aria-hidden="true">.</span></h1>
          <p>{content.description}</p>
        </header>
        <div className="workspace-route-loading-toolbar" aria-hidden="true"><i /><i /><b /></div>
        {kind === "calendar" ? (
          <section className="workspace-route-loading-panel" aria-hidden="true">
            <div className="workspace-route-loading-panel-head"><i /><b /><i /></div>
            <div className="workspace-route-loading-calendar">
              {Array.from({ length: 35 }, (_, index) => <i key={index} />)}
            </div>
          </section>
        ) : kind === "assistant" ? (
          <section className="workspace-route-loading-assistant" aria-hidden="true">
            <div className="workspace-route-loading-panel"><i /><b /><span /><span /><span /></div>
            <div className="workspace-route-loading-panel"><i /><span /><span /><b /><span /></div>
          </section>
        ) : kind === "inbox" ? (
          <section className="workspace-route-loading-panel workspace-route-loading-list" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => <div key={index}><i /><span /><b /><em /></div>)}
          </section>
        ) : (
          <>
            <div className="workspace-route-loading-metrics" aria-hidden="true">{Array.from({ length: 3 }, (_, index) => <div className="workspace-route-loading-panel" key={index}><i /><b /><span /></div>)}</div>
            <section className="workspace-route-loading-panel workspace-route-loading-record" aria-hidden="true"><b /><span /><span /><span /><span /><i /></section>
          </>
        )}
      </section>
      <p className="workspace-route-loading-status" role="status">{content.status}</p>
    </main>
  );
}
