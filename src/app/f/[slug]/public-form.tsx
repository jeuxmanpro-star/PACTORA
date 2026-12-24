"use client";

import { useMemo, useRef, useState } from "react";
import { evaluateFormCondition, getVisibleFormFields, type OrganizationFormSchema } from "@/lib/organization-forms";

export function PublicForm({ slug, title, description, schema }: { slug: string; title: string; description: string; schema: OrganizationFormSchema }) {
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const pages = schema.pages?.length ? schema.pages.filter((page) => evaluateFormCondition(page.visibleWhen, answers)) : [{ id: "default", title: "Questions" }];
  const currentPage = pages[Math.min(pageIndex, Math.max(0, pages.length - 1))];
  const visibleFields = useMemo(() => getVisibleFormFields(schema, answers), [schema, answers]);
  const pageFields = visibleFields.filter((field) => !schema.pages?.length ? true : (field.pageId || schema.pages[0]?.id) === currentPage?.id);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const response = await fetch(`/api/public/forms/${slug}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers, website: (new FormData(event.currentTarget).get("website") || "") }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Envoi impossible.");
      setDone(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Envoi impossible."); }
    finally { setBusy(false); }
  }

  function nextPage() {
    if (!formRef.current?.reportValidity()) return;
    setPageIndex((index) => Math.min(index + 1, pages.length - 1));
  }

  if (done) return <section className="rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-8 text-center"><h1 className="text-2xl font-semibold">Merci pour votre réponse.</h1><p className="mt-2 text-sm text-[var(--muted)]">Votre réponse a bien été enregistrée.</p><a className="button-primary mt-5 inline-flex" href={"/f/"+slug+"/results"}>Consulter les résultats ↗</a></section>;

  return <form ref={formRef} onSubmit={submit} className="space-y-6 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-9">
    <header><h1 className="text-3xl font-semibold tracking-tight">{title}</h1>{description ? <p className="mt-3 whitespace-pre-wrap text-sm text-[var(--muted)]">{description}</p> : null}</header>
    <div className="flex items-center justify-between gap-3 text-xs text-[var(--muted)]"><span>{currentPage?.title || "Questions"}</span><span>Étape {pageIndex + 1} / {pages.length}</span></div>
    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-raised)]"><div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${((pageIndex + 1) / Math.max(1, pages.length)) * 100}%` }} /></div>
    {pageFields.map((field) => <fieldset key={field.id} className="space-y-2"><legend className="text-sm font-medium">{field.label}{field.required ? " *" : ""}</legend>
      {field.type === "single_choice" ? <div className="space-y-2">{field.options?.map((option) => <label key={option} className="flex items-center gap-2 text-sm"><input required={field.required && !answers[field.id]} type="radio" name={field.id} value={option} checked={answers[field.id] === option} onChange={() => setAnswers((current) => ({ ...current, [field.id]: option }))} />{option}</label>)}</div>
      : field.type === "multiple_choice" ? <div className="space-y-2">{field.options?.map((option) => <label key={option} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Array.isArray(answers[field.id]) && (answers[field.id] as string[]).includes(option)} onChange={(event) => setAnswers((current) => { const old = Array.isArray(current[field.id]) ? current[field.id] as string[] : []; return { ...current, [field.id]: event.target.checked ? [...old, option] : old.filter((item) => item !== option) }; })} />{option}</label>)}</div>
      : field.type === "textarea" ? <textarea required={field.required} maxLength={10000} className="min-h-28 w-full rounded-xl border border-[var(--line)] bg-transparent p-3 text-sm" placeholder={field.placeholder} value={(answers[field.id] as string) || ""} onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.value }))} />
      : <input required={field.required} type={field.type === "number" ? "number" : field.type === "email" ? "email" : "text"} maxLength={10000} className="w-full rounded-xl border border-[var(--line)] bg-transparent p-3 text-sm" placeholder={field.placeholder} value={(answers[field.id] as string) || ""} onChange={(event) => setAnswers((current) => ({ ...current, [field.id]: event.target.value }))} />}
    </fieldset>)}
    <label aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">Ne pas remplir<input tabIndex={-1} autoComplete="off" name="website" /></label>
    {error ? <p className="text-sm text-red-600" role="alert">{error}</p> : null}
    <div className="flex gap-3">{pageIndex > 0 ? <button className="quiet-button flex-1" type="button" onClick={() => setPageIndex((index) => Math.max(0, index - 1))}>Retour</button> : null}
      {pageIndex < pages.length - 1 ? <button className="button-primary flex-1" type="button" onClick={nextPage}>Continuer</button> : <button className="button-primary flex-1" type="submit" disabled={busy || !visibleFields.length}>{busy ? "Envoi…" : "Envoyer mes réponses"}</button>}
    </div>
    <p className="text-center text-xs text-[var(--muted)]">Formulaire sécurisé · Propulsé par PACTORA</p>
  </form>;
}
