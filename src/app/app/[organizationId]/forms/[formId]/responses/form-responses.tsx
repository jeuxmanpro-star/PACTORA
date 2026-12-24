"use client";

import { useEffect, useState } from "react";

type ResponseData = { title: string; fields: Array<{ id: string; label: string }>; submissions: Array<{ id: string; answers: Record<string, string | string[]>; submitted_at: string }>; total: number };

function csvCell(value: unknown): string {
  const text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
  return `"${text.replace(/"/g, '""')}"`;
}

export function FormResponses({ organizationId, formId }: { organizationId: string; formId: string }) {
  const [data, setData] = useState<ResponseData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/organizations/${organizationId}/forms/${formId}/responses`, { cache: "no-store" })
      .then(async (response) => { const json = await response.json(); if (!response.ok) throw new Error(json.error || "Chargement impossible."); if (active) setData(json); })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); });
    return () => { active = false; };
  }, [organizationId, formId]);

  function exportCsv() {
    if (!data) return;
    const rows = [
      ["Date de réception", ...data.fields.map((field) => field.label)],
      ...data.submissions.map((submission) => [new Date(submission.submitted_at).toISOString(), ...data.fields.map((field) => submission.answers[field.id])]),
    ];
    const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "pactora-reponses.csv"; anchor.click(); URL.revokeObjectURL(url);
  }

  if (error) return <p className="auth-error" role="alert">{error}</p>;
  if (!data) return <div className="file-card p-8" role="status">Chargement des réponses…</div>;
  return <section className="workspace-section space-y-4">
    <div className="workspace-section-heading"><div><p className="eyebrow">COLLECTE</p><h2>{data.total} réponse(s) reçue(s)</h2></div><button className="button-primary" type="button" disabled={!data.submissions.length} onClick={exportCsv}>Exporter CSV</button></div>
    {data.submissions.length ? <div className="space-y-3">{data.submissions.map((submission, index) => <article key={submission.id} className="file-card space-y-3 p-4"><div className="flex justify-between gap-3"><strong>Réponse #{data.total - index}</strong><time className="text-xs text-[var(--muted)]">{new Date(submission.submitted_at).toLocaleString("fr-FR")}</time></div><div className="grid gap-3 sm:grid-cols-2">{data.fields.map((field) => <div key={field.id}><p className="text-xs text-[var(--muted)]">{field.label}</p><p className="whitespace-pre-wrap text-sm">{Array.isArray(submission.answers[field.id]) ? (submission.answers[field.id] as string[]).join(", ") : submission.answers[field.id] || "—"}</p></div>)}</div></article>)}</div> : <div className="workspace-empty"><h3>Aucune réponse pour le moment.</h3><p>Partagez le lien public de votre formulaire pour commencer à recevoir des réponses.</p></div>}
    {data.total > data.submissions.length ? <p className="text-xs text-[var(--muted)]">Les 500 réponses les plus récentes sont affichées. Le total complet est conservé.</p> : null}
  </section>;
}
