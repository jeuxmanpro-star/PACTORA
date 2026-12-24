"use client";

import { useEffect, useState } from "react";

type ResponseData = {
  title: string;
  fields: Array<{ id: string; label: string; type?: string; options?: string[] }>;
  submissions: Array<{ id: string; answers: Record<string, string | string[]>; submitted_at: string }>;
  total: number;
  offset: number;
  pageSize: number;
  hasMore: boolean;
};

const PAGE_SIZE = 50;

function csvCell(value: unknown): string {
  let text = Array.isArray(value) ? value.join("; ") : String(value ?? "");
  // Prevent spreadsheet formula injection when opening exported responses in Excel/Calc.
  if (/^[\\s\\u0000-\\u001f]*[=+\\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

function downloadCsv(fields: ResponseData["fields"], submissions: ResponseData["submissions"]) {
  const rows = [
    ["Date de réception", ...fields.map((field) => field.label)],
    ...submissions.map((submission) => [
      new Date(submission.submitted_at).toISOString(),
      ...fields.map((field) => submission.answers[field.id]),
    ]),
  ];
  const csv = "\\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\\r\\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "pactora-reponses-integrales.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FormResponses({ organizationId, formId }: { organizationId: string; formId: string }) {
  const [data, setData] = useState<ResponseData | null>(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    fetch(`/api/organizations/${organizationId}/forms/${formId}/responses?offset=${page * PAGE_SIZE}&limit=${PAGE_SIZE}`, { cache: "no-store" })
      .then(async (response) => {
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || "Chargement impossible.");
        if (active) setData(json);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); });
    return () => { active = false; };
  }, [organizationId, formId, page]);

  async function exportAllResponses() {
    if (!data || exporting) return;
    setExporting(true);
    setExportStatus("Préparation de l’export…");
    setError("");
    try {
      const all = [...data.submissions];
      const firstOffset = 0;
      let offset = firstOffset;
      let total = data.total;
      while (offset < total) {
        setExportStatus(`Récupération des réponses : ${Math.min(offset + PAGE_SIZE, total)} / ${total}`);
        const response = await fetch(`/api/organizations/${organizationId}/forms/${formId}/responses?offset=${offset}&limit=${PAGE_SIZE}`, { cache: "no-store" });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || "Export interrompu.");
        total = Number(json.total);
        all.splice(offset, PAGE_SIZE, ...(json.submissions ?? []));
        if (!json.submissions?.length) break;
        offset += json.submissions.length;
      }
      const unique = new Map(all.map((submission) => [submission.id, submission]));
      const submissions = [...unique.values()].sort((a, b) =>
        b.submitted_at.localeCompare(a.submitted_at) || b.id.localeCompare(a.id));
      downloadCsv(data.fields, submissions);
      setExportStatus(`${submissions.length} réponse(s) exportée(s).`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Export impossible.");
      setExportStatus("");
    } finally {
      setExporting(false);
    }
  }

  const choiceAnalytics = data?.fields.filter((field) => field.type === "single_choice" || field.type === "multiple_choice").map((field) => {
    const counts = new Map<string, number>();
    for (const submission of data.submissions) {
      const answer = submission.answers[field.id];
      for (const option of Array.isArray(answer) ? answer : typeof answer === "string" && answer ? [answer] : []) counts.set(option, (counts.get(option) || 0) + 1);
    }
    return { field, counts: [...counts.entries()].sort((a, b) => b[1] - a[1]) };
  }).filter((item) => item.counts.length) || [];

  if (error && !data) return <p className="auth-error" role="alert">{error}</p>;
  if (!data) return <div className="file-card p-8" role="status">Chargement des réponses…</div>;
  const pageCount = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const firstVisible = data.total === 0 ? 0 : data.offset + 1;
  const lastVisible = data.offset + data.submissions.length;

  return <section className="workspace-section space-y-4">
    <div className="workspace-section-heading">
      <div><p className="eyebrow">COLLECTE</p><h2>{data.total} réponse(s) reçue(s)</h2><p className="mt-1 text-xs text-[var(--muted)]">Affichage {firstVisible}–{lastVisible} sur {data.total}</p></div>
      <button className="button-primary" type="button" disabled={!data.total || exporting} onClick={exportAllResponses}>{exporting ? "Export en cours…" : "Exporter toutes les réponses ↓"}</button>
    </div>
    {exportStatus && <p className="text-xs text-[var(--muted)]" role="status">{exportStatus}</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    {choiceAnalytics.length ? <div className="grid gap-3 lg:grid-cols-2">
      {choiceAnalytics.map(({ field, counts }) => <article key={field.id} className="file-card space-y-3 p-4">
        <div><h3 className="font-semibold">{field.label}</h3><p className="mt-1 text-xs text-[var(--muted)]">Répartition sur cette page ({data.submissions.length} réponses)</p></div>
        {counts.map(([option, count]) => <div key={option} className="space-y-1"><div className="flex justify-between gap-3 text-xs"><span>{option}</span><strong>{count}</strong></div><div className="h-2 overflow-hidden rounded-full bg-[var(--surface-raised)]"><div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${Math.min(100, data.submissions.length ? count / data.submissions.length * 100 : 0)}%` }} /></div></div>)}
      </article>)}
    </div> : null}
    {data.submissions.length ? <div className="space-y-3">
      {data.submissions.map((submission, index) => <article key={submission.id} className="file-card space-y-3 p-4">
        <div className="flex justify-between gap-3"><strong>Réponse #{data.total - data.offset - index}</strong><time className="text-xs text-[var(--muted)]">{new Date(submission.submitted_at).toLocaleString("fr-FR")}</time></div>
        <div className="grid gap-3 sm:grid-cols-2">{data.fields.map((field) => <div key={field.id}><p className="text-xs text-[var(--muted)]">{field.label}</p><p className="whitespace-pre-wrap break-words text-sm">{Array.isArray(submission.answers[field.id]) ? (submission.answers[field.id] as string[]).join(", ") : submission.answers[field.id] || "—"}</p></div>)}</div>
      </article>)}
    </div> : <div className="workspace-empty"><h3>Aucune réponse pour le moment.</h3><p>Partagez le lien public de votre formulaire pour commencer à recevoir des réponses.</p></div>}
    {pageCount > 1 && <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4" aria-label="Pagination des réponses">
      <button className="quiet-button" type="button" disabled={page === 0} onClick={() => setPage((current) => Math.max(0, current - 1))}>← Précédent</button>
      <span className="text-xs text-[var(--muted)]">Page {page + 1} sur {pageCount}</span>
      <button className="quiet-button" type="button" disabled={!data.hasMore} onClick={() => setPage((current) => current + 1)}>Suivant →</button>
    </nav>}
    <p className="text-xs text-[var(--muted)]">L’export récupère toutes les réponses, au-delà de la page affichée. Les champs sont protégés contre l’exécution de formules lors de l’ouverture dans un tableur.</p>
  </section>;
}
