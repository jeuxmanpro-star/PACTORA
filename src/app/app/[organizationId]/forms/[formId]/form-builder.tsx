"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormCondition, FormField, FormFieldType, FormPage, OrganizationFormSchema } from "@/lib/organization-forms";
type FormData = { id: string; title: string; description: string; form_schema: OrganizationFormSchema; status: string; public_slug: string | null };
const types: Array<{ value: FormFieldType; label: string }> = [
  { value: "text", label: "Texte court" }, { value: "textarea", label: "Texte long" }, { value: "email", label: "Adresse e-mail" },
  { value: "phone", label: "Téléphone" }, { value: "url", label: "Site web" }, { value: "date", label: "Date" },
  { value: "number", label: "Nombre" }, { value: "rating", label: "Note / évaluation" }, { value: "single_choice", label: "Choix unique" }, { value: "multiple_choice", label: "Choix multiples" },
];
export function FormBuilder({ organizationId, formId }: { organizationId: string; formId: string }) {
  const [form, setForm] = useState<FormData | null>(null), [fields, setFields] = useState<FormField[]>([]), [pages, setPages] = useState<FormPage[]>([]);
  const [title, setTitle] = useState(""), [description, setDescription] = useState(""), [publicResults, setPublicResults] = useState(false);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false);
  const router = useRouter();
  useEffect(() => {
    let active = true;
    fetch(`/api/organizations/${organizationId}/forms/${formId}`, { cache: "no-store" }).then(async (response) => {
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Chargement impossible."); if (!active) return;
      setForm(data.form); setTitle(data.form.title); setDescription(data.form.description || ""); setFields(data.form.form_schema.fields || []);
      setPages(data.form.form_schema.pages || []); setPublicResults(data.form.form_schema.publicResults === true);
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); });
    return () => { active = false; };
  }, [organizationId, formId]);
  function addPage() { if (pages.length >= 12) return; setPages((current) => [...current, { id: `page_${Math.random().toString(36).slice(2, 9)}`, title: `Page ${current.length + 1}` }]); setSaved(false); }
  function updatePage(id: string, nextTitle: string) { setPages((current) => current.map((page) => page.id === id ? { ...page, title: nextTitle } : page)); setSaved(false); }
  function updateField(id: string, patch: Partial<FormField>) { setFields((current) => current.map((field) => field.id === id ? { ...field, ...patch } : field)); setSaved(false); }
  function updateCondition(id: string, patch: Partial<FormCondition>) { setFields((current) => current.map((field) => field.id === id ? { ...field, visibleWhen: field.visibleWhen ? { ...field.visibleWhen, ...patch } : undefined } : field)); setSaved(false); }
  function addField(type: FormFieldType = "text") {
    const id = `q_${Math.random().toString(36).slice(2, 10)}`;
    setFields((current) => [...current, { id, type, label: "Nouvelle question", required: false, ...(type === "single_choice" || type === "multiple_choice" ? { options: ["Option 1", "Option 2"] } : {}) }]); setSaved(false);
  }
  function removeField(id: string) { setFields((current) => current.filter((field) => field.id !== id)); setSaved(false); }
  function moveField(index: number, direction: -1 | 1) { setFields((current) => { const next = [...current], target = index + direction; if (target < 0 || target >= next.length) return current; [next[index], next[target]] = [next[target], next[index]]; return next; }); setSaved(false); }
  async function save(publish = false) {
    setBusy(true); setError(""); setSaved(false);
    const schema: OrganizationFormSchema = { version: 1, fields, ...(pages.length ? { pages } : {}), ...(publicResults ? { publicResults: true } : {}) };
    try {
      const response = await fetch(`/api/organizations/${organizationId}/forms/${formId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, description, schema, publish }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || "Sauvegarde impossible.");
      setForm((current) => current ? { ...current, ...data.form, title, description, form_schema: schema } : current); setSaved(true); if (publish) router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Sauvegarde impossible."); } finally { setBusy(false); }
  }
  if (error && !form) return <p className="auth-error" role="alert">{error}</p>;
  if (!form) return <div className="file-card p-8" role="status">Chargement du constructeur…</div>;
  return <section className="workspace-section space-y-5">
    <div className="file-card space-y-3 p-5">
      <label className="block text-sm font-medium">Titre du formulaire<input className="mt-1 w-full" value={title} maxLength={160} onChange={(event) => { setTitle(event.target.value); setSaved(false); }} /></label>
      <label className="block text-sm font-medium">Description<textarea className="mt-1 min-h-20 w-full" value={description} maxLength={2000} onChange={(event) => { setDescription(event.target.value); setSaved(false); }} /></label>
      <label className="flex items-start gap-3 rounded-xl border border-[var(--line)] p-3 text-sm"><input type="checkbox" className="mt-1" checked={publicResults} onChange={(event) => { setPublicResults(event.target.checked); setSaved(false); }} /><span><strong>Publier les résultats agrégés</strong><small className="mt-1 block text-[var(--muted)]">Seules les répartitions des questions à choix seront visibles publiquement. Les réponses individuelles, textes et données personnelles restent privées.</small></span></label>
      <div className="flex flex-wrap items-center gap-2"><button className="button-primary" type="button" disabled={busy} onClick={() => save(false)}>{busy ? "Enregistrement…" : "Enregistrer le brouillon"}</button><button className="quiet-button" type="button" disabled={busy || fields.length === 0} onClick={() => save(true)}>Enregistrer et publier ↗</button>
        {saved && <span className="text-sm text-green-700" role="status">Enregistré</span>}
        {form.status === "published" ? <span className="text-sm">Publié · <a className="underline" href={`/f/${form.public_slug}`} target="_blank" rel="noreferrer">Ouvrir le formulaire</a>{publicResults ? <> · <a className="underline" href={`/f/${form.public_slug}/results`} target="_blank" rel="noreferrer">Voir les résultats</a></> : null}</span> : <span className="text-sm text-[var(--muted)]">Brouillon</span>}
      </div>{error && <p className="auth-error" role="alert">{error}</p>}
    </div>
    <div className="file-card space-y-3 p-4"><div className="flex items-center justify-between gap-3"><div><p className="eyebrow">PARCOURS</p><h2 className="font-semibold">Pages du formulaire ({pages.length || 1}/12)</h2></div><button className="quiet-button" type="button" disabled={pages.length >= 12} onClick={addPage}>＋ Ajouter une page</button></div>
      {pages.map((page, index) => <label key={page.id} className="block text-sm">Page {index + 1}<input className="mt-1 w-full" value={page.title} maxLength={100} onChange={(event) => updatePage(page.id, event.target.value)} /></label>)}
      <p className="text-xs text-[var(--muted)]">Les pages sont affichées dans l’ordre. Les conditions d’affichage avancées seront appliquées aux questions qui les référencent.</p>
    </div>
    <div className="workspace-section-heading"><div><p className="eyebrow">CONSTRUCTEUR</p><h2>Questions ({fields.length}/50)</h2></div></div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{types.map((type) => <button key={type.value} className="file-card p-3 text-left text-sm transition hover:-translate-y-0.5" type="button" disabled={fields.length >= 50} onClick={() => addField(type.value)}>＋ Ajouter : {type.label}</button>)}</div>
    <div className="space-y-3">{fields.map((field, index) => <article key={field.id} className="file-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>Question {index + 1}</strong><div className="flex gap-2"><button className="quiet-button" type="button" disabled={index === 0} onClick={() => moveField(index, -1)} aria-label="Monter">↑</button><button className="quiet-button" type="button" disabled={index === fields.length - 1} onClick={() => moveField(index, 1)} aria-label="Descendre">↓</button><button className="quiet-button" type="button" onClick={() => removeField(field.id)}>Supprimer</button></div></div>
      <label className="block text-sm">Intitulé<input className="mt-1 w-full" value={field.label} maxLength={160} onChange={(event) => updateField(field.id, { label: event.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">{pages.length ? <label className="block text-sm">Page<select className="mt-1 w-full" value={field.pageId || pages[0].id} onChange={(event) => updateField(field.id, { pageId: event.target.value })}>{pages.map((page) => <option key={page.id} value={page.id}>{page.title}</option>)}</select></label> : null}
        <div className="space-y-2"><label className="block text-sm">Afficher cette question selon<select className="mt-1 w-full" value={field.visibleWhen?.fieldId || ""} onChange={(event) => updateField(field.id, { visibleWhen: event.target.value ? { fieldId: event.target.value, operator: "answered" } : undefined })}><option value="">Toujours afficher</option>{fields.filter((candidate) => fields.findIndex((item) => item.id === candidate.id) < index).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}</select></label>{field.visibleWhen ? <div className="grid gap-2 sm:grid-cols-2"><label className="block text-sm">Condition<select className="mt-1 w-full" value={field.visibleWhen.operator} onChange={(event) => updateCondition(field.id, { operator: event.target.value as FormCondition["operator"], ...(event.target.value === "answered" ? { value: undefined } : {}) })}><option value="answered">A reçu une réponse</option><option value="equals">Est égal à</option><option value="not_equals">Est différent de</option><option value="contains">Contient</option></select></label>{field.visibleWhen.operator !== "answered" ? <label className="block text-sm">Valeur attendue{fields.find((candidate) => candidate.id === field.visibleWhen?.fieldId)?.options?.length ? <select className="mt-1 w-full" value={field.visibleWhen.value || ""} onChange={(event) => updateCondition(field.id, { value: event.target.value })}><option value="">Choisir une valeur</option>{fields.find((candidate) => candidate.id === field.visibleWhen?.fieldId)?.options?.map((option) => <option key={option} value={option}>{option}</option>)}</select> : <input className="mt-1 w-full" value={field.visibleWhen.value || ""} maxLength={240} onChange={(event) => updateCondition(field.id, { value: event.target.value })} />}</label> : null}</div> : null}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm">Type<select className="mt-1 w-full" value={field.type} onChange={(event) => { const type = event.target.value as FormFieldType; updateField(field.id, { type, options: type === "single_choice" || type === "multiple_choice" ? field.options?.length ? field.options : ["Option 1", "Option 2"] : undefined, ratingMax: type === "rating" ? field.ratingMax || 5 : undefined }); }}>{types.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /> Réponse obligatoire</label></div>
      {field.type === "single_choice" || field.type === "multiple_choice" ? <label className="block text-sm">Options (une par ligne)<textarea className="mt-1 min-h-24 w-full" value={(field.options || []).join("\n")} onChange={(event) => updateField(field.id, { options: event.target.value.split("\n").slice(0, 30) })} /></label> : field.type === "rating" ? <label className="block text-sm">Échelle maximale<select className="mt-1 w-full" value={field.ratingMax || 5} onChange={(event) => updateField(field.id, { ratingMax: Number(event.target.value) })}>{Array.from({ length: 8 }, (_, index) => index + 3).map((value) => <option key={value} value={value}>{value} niveaux</option>)}</select></label> : <label className="block text-sm">Texte indicatif<input className="mt-1 w-full" value={field.placeholder || ""} maxLength={240} onChange={(event) => updateField(field.id, { placeholder: event.target.value })} /></label>}
    </article>)}</div>
    <div className="file-card space-y-3 p-5"><p className="eyebrow">APERÇU</p><h3 className="text-xl font-semibold">{title || "Sans titre"}</h3><p className="text-sm">{description}</p>{fields.map((field) => <div key={field.id} className="space-y-1"><p className="text-sm font-medium">{field.label}{field.required ? " *" : ""}</p><p className="text-xs text-[var(--muted)]">{types.find((type) => type.value === field.type)?.label}{field.options?.length ? ` · ${field.options.join(", ")}` : field.type === "rating" ? ` · sur ${field.ratingMax || 5}` : ""}</p></div>)}</div>
  </section>;
}
