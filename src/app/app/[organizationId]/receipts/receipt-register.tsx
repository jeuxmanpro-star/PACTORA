"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

export type ReceiptRegisterRow = {
  id: string; receiptNumber: string; issueDate: string; amount: string; amountMinor: string;
  currency: string; method: string; reference: string | null; invoiceNumber: string;
  invoiceId: string; payerName: string; issuedAt: string;
};

const methods: Record<string, string> = {
  cash: "Espèces", bank_transfer: "Virement", mobile_money: "Mobile Money",
  card: "Carte", cheque: "Chèque", other: "Autre",
};

export function ReceiptRegister({ rows, totalCount, totalSummaries, organizationId }: {
  rows: ReceiptRegisterRow[]; totalCount: number; totalSummaries: { currency: string; amount: string }[]; organizationId: string;
}) {
  const [search, setSearch] = useState("");
  const [method, setMethod] = useState("all");
  const [period, setPeriod] = useState("all");
  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase("fr");
    const now = new Date();
    return rows.filter(row => {
      const textMatch = !needle || [row.receiptNumber,row.invoiceNumber,row.payerName,row.reference ?? ""]
        .some(value => value.toLocaleLowerCase("fr").includes(needle));
      const methodMatch = method === "all" || row.method === method;
      const issued = new Date(row.issueDate + "T12:00:00");
      const age = now.getTime() - issued.getTime();
      const periodMatch = period === "all"
        || (period === "year" && issued.getFullYear() === now.getFullYear())
        || (period === "30" && age >= 0 && age <= 30 * 86_400_000);
      return textMatch && methodMatch && periodMatch;
    });
  }, [rows, search, method, period]);

  return <div className="space-y-5">
    <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <article className="file-card p-4"><p className="text-xs text-[var(--muted)]">Reçus émis</p><p className="mt-1 text-2xl font-semibold tabular-nums">{totalCount}</p><p className="mt-1 text-xs text-[var(--muted)]">Justificatifs immuables</p></article>
      {totalSummaries.map(summary => <article className="file-card p-4" key={summary.currency}><p className="text-xs text-[var(--muted)]">Total encaissé · {summary.currency}</p><p className="mt-1 text-xl font-semibold tabular-nums">{summary.amount}</p></article>)}
    </section>
    <section className="workspace-section space-y-4">
      <div className="workspace-section-heading"><div><p className="eyebrow">REGISTRE COMPTABLE</p><h2>Historique des reçus</h2><p className="mt-1 text-xs text-[var(--muted)]">Chaque ligne ouvre le reçu original et sa facture source.</p></div><span>{filtered.length} / {rows.length}</span></div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_190px_180px]">
        <input aria-label="Rechercher un reçu" value={search} onChange={e => setSearch(e.target.value)} placeholder="N° reçu, facture, client ou référence…" />
        <select aria-label="Filtrer par mode de paiement" value={method} onChange={e => setMethod(e.target.value)}>
          <option value="all">Tous les modes</option>{Object.entries(methods).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <select aria-label="Filtrer par période" value={period} onChange={e => setPeriod(e.target.value)}>
          <option value="all">Toute période</option><option value="30">30 derniers jours</option><option value="year">Cette année</option>
        </select>
      </div>
      {filtered.length ? <div className="space-y-2">
        {filtered.map(row => <article key={row.id} className="file-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><strong>{row.receiptNumber}</strong><span className="rounded-full border border-[var(--line)] px-2 py-1 text-xs">{methods[row.method] ?? row.method}</span></div>
            <p className="mt-1 text-sm text-[var(--muted)]">{row.payerName} · Facture {row.invoiceNumber}</p>
            <p className="mt-1 text-xs text-[var(--muted)]">{new Date(row.issueDate + "T12:00:00").toLocaleDateString("fr-FR")}{row.reference ? " · Réf. " + row.reference : ""}</p>
          </div>
          <div className="flex items-center justify-between gap-4 md:justify-end">
            <strong className="whitespace-nowrap tabular-nums">{row.amount}</strong>
            <Link className="quiet-button" href={"/app/" + organizationId + "/receipts/" + row.id}>Ouvrir ↗</Link>
            <Link className="quiet-button" href={"/app/" + organizationId + "/documents/" + row.invoiceId}>Facture ↗</Link>
          </div>
        </article>)}
      </div> : <div className="workspace-empty"><h3>{rows.length ? "Aucun reçu ne correspond." : "Aucun reçu enregistré."}</h3><p>{rows.length ? "Modifiez la recherche ou les filtres." : "Les reçus apparaissent ici automatiquement après l’enregistrement d’un paiement réel sur une facture."}</p></div>}
    </section>
  </div>;
}
