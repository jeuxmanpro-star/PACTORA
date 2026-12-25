import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateOrganizationFormSchema } from "@/lib/organization-forms";
type PublicFormRecord = { id: string; title: string; description: string; form_schema: unknown };
type ResultRow = { form_title: string; submission_count: number; field_id: string; field_label: string; option_value: string; vote_count: number };
export const dynamic = "force-dynamic";
export default async function PublicFormResultsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; if (!/^[a-f0-9]{36}$/.test(slug)) notFound();
  let supabase; try { supabase = await createSupabaseServerClient(); } catch { notFound(); }
  const { data: formData, error: formError } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  const form = formData as unknown as PublicFormRecord | null, schema = form ? validateOrganizationFormSchema(form.form_schema) : null;
  if (formError || !form || !schema?.publicResults) notFound();
  const { data, error } = await supabase.rpc("get_public_organization_form_results", { p_slug: slug }); if (error) notFound();
  const rows = (data ?? []) as ResultRow[], grouped = new Map<string, { label: string; options: Array<{ label: string; count: number }> }>();
  for (const row of rows) { const group = grouped.get(row.field_id) ?? { label: row.field_label, options: [] }; group.options.push({ label: row.option_value, count: Number(row.vote_count) }); grouped.set(row.field_id, group); }
  const total = rows.length ? Number(rows[0].submission_count) : 0;
  return <main className="mx-auto min-h-screen max-w-3xl px-5 py-12">
    <div className="mb-8 flex items-center gap-2 text-sm font-semibold tracking-[.18em]"><span className="h-2 w-2 rounded-full bg-[var(--accent)]" /> PACTORA · RÉSULTATS</div>
    <header className="mb-8"><p className="eyebrow">RÉSULTATS PUBLICS AGRÉGÉS</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">{form.title}</h1><p className="mt-2 text-sm text-[var(--muted)]">{total} réponse(s) enregistrée(s). Les réponses individuelles et les champs personnels restent confidentiels.</p></header>
    {grouped.size ? <section className="space-y-5">{Array.from(grouped.entries()).map(([id, group]) => { const max = Math.max(1, ...group.options.map((option) => option.count)), sum = group.options.reduce((value, option) => value + option.count, 0); return <article key={id} className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5"><div className="mb-4 flex items-center justify-between gap-3"><h2 className="font-semibold">{group.label}</h2><span className="text-xs text-[var(--muted)]">{sum} sélection(s)</span></div><div className="space-y-3">{group.options.map((option) => <div key={option.label}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{option.label}</span><strong>{option.count} · {sum ? Math.round(option.count / sum * 100) : 0}%</strong></div><div className="h-2 overflow-hidden rounded-full bg-[var(--surface-raised)]"><div className="h-full rounded-full bg-[var(--accent)]" style={{ width: `${option.count / max * 100}%` }} /></div></div>)}</div></article>; })}</section> : <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-sm text-[var(--muted)]">Aucune question à choix n’est configurée dans ce formulaire.</section>}
    <Link href={`/f/${slug}`} className="button-primary mt-8 inline-flex">Retour au formulaire ↗</Link>
    <p className="mt-6 text-center text-xs text-[var(--muted)]">Les résultats sont calculés à partir des questions à choix uniquement. PACTORA ne publie aucune réponse libre ni donnée personnelle.</p>
  </main>;
}
