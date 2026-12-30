type TimelineEvent = {
  event_id: string;
  event_type: string;
  occurred_at: string;
  actor_user_id: string | null;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
};

function eventLabel(type: string) {
  if (type === "document.version_uploaded") return "VERSION";
  if (type === "stamp.applied_to_document") return "CACHETAGE";
  if (type === "contract.evidence_added") return "CONTRAT";
  if (type === "sales_document.file_linked") return "PIÈCE COMMERCIALE";
  if (type === "document.archived") return "ARCHIVAGE";
  if (type === "signature.location_captured") return "LOCUS";
  if (type === "document.updated") return "MODIFICATION";
  return "ÉVÉNEMENT";
}

export function DocumentEvidenceTimeline({ events }: { events: TimelineEvent[] }) {
  if (!events.length) {
    return <div className="workspace-empty"><p>Aucun événement de traçabilité supplémentaire pour le moment.</p></div>;
  }

  return (
    <ol className="document-evidence-timeline" aria-label="Chronologie des preuves documentaires">
      {events.map((event) => (
        <li key={event.event_id} className="document-evidence-event">
          <span className="document-evidence-event-marker" aria-hidden="true" />
          <div className="document-evidence-event-content">
            <div className="document-evidence-event-heading">
              <span className="eyebrow">{eventLabel(event.event_type)}</span>
              <time dateTime={event.occurred_at}>{new Date(event.occurred_at).toLocaleString("fr-FR")}</time>
            </div>
            <h3>{event.title}</h3>
            <p>{event.description}</p>
            {event.actor_user_id && <small>Compte acteur · {event.actor_user_id.slice(0, 8)}</small>}
            {typeof event.metadata.checksum_sha256 === "string" && (
              <p className="file-checksum">SHA-256 · <code>{event.metadata.checksum_sha256}</code></p>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
