"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { FormField, FormFieldType, OrganizationFormSchema } from "@/lib/organization-forms";

type FormData = { id: string; title: string; description: string; form_schema: OrganizationFormSchema; status: string; public_slug: string | null };

const types: Array<{ value: FormFieldType; label: string }> = [
  { value: "text", label: "Texte court" }, { value: "textarea", label: "Texte long" },
  { value: "email", label: "Adresse e-mail" }, { value: "number", label: "Nombre" },
  { value: "single_choice", label: "Choix unique" }, { value: "multiple_choice", label: "Choix multiples" },
];

export function FormBuilder({ organizationId, formId }: { organizationId: string; formId: string }) {
  const [form, setForm] = useState<FormData | null>(null);
  const [fields, setFields] = useState<FormField[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const router = useRouter();

  useEffect(() => {
    let active = true;
    fetch(`/api/organizations/${organizationId}/forms/${formId}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Chargement impossible.");
        if (!active) return;
        setForm(data.form); setTitle(data.form.title); setDescription(data.form.description || "");
        setFields(data.form.form_schema.fields || []);
      })
      .catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Chargement impossible."); });
    return () => { active = false; };
  }, [organizationId, formId]);

  function updateField(id: string, patch: Partial<FormField>) {
    setFields((current) => current.map((field) => field.id === id ? { ...field, ...patch } : field));
    setSaved(false);
  }
  function addField(type: FormFieldType = "text") {
    const id = `q_${Math.random().toString(36).slice(2, 10)}`;
    setFields((current) => [...current, { id, type, label: "Nouvelle question", required: false,
      ...(type === "single_choice" || type === "multiple_choice" ? { options: ["Option 1", "Option 2"] } : {}) }]);
    setSaved(false);
  }
  function removeField(id: string) { setFields((current) => current.filter((field) => field.id !== id)); setSaved(false); }
  function moveField(index: number, direction: -1 | 1) {
    setFields((current) => {
      const next = [...current]; const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    setSaved(false);
  }

  async function save(publish = false) {
    setBusy(true); setError(""); setSaved(false);
    try {
      const response = await fetch(`/api/organizations/${organizationId}/forms/${formId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description, schema: { version: 1, fields }, publish }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Sauvegarde impossible.");
      setForm((current) => current ? { ...current, ...data.form, title, description, form_schema: { version: 1, fields } } : current);
      setSaved(true);
      if (publish) router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Sauvegarde impossible."); }
    finally { setBusy(false); }
  }

  if (error && !form) return <p className="auth-error" role="alert">{error}</p>;
  if (!form) return <div className="file-card p-8" role="status">Chargement du constructeur…</div>;

  return <section className="workspace-section space-y-5">
    <div className="file-card space-y-3 p-5">
      <label className="block text-sm font-medium">Titre du formulaire<input className="mt-1 w-full" value={title} maxLength={160} onChange={(event) => { setTitle(event.target.value); setSaved(false); }} /></label>
      <label className="block text-sm font-medium">Description<textarea className="mt-1 min-h-20 w-full" value={description} maxLength={2000} onChange={(event) => { setDescription(event.target.value); setSaved(false); }} /></label>
      <div className="flex flex-wrap items-center gap-2">
        <button className="button-primary" type="button" disabled={busy} onClick={() => save(false)}>{busy ? "Enregistrement…" : "Enregistrer le brouillon"}</button>
        <button className="quiet-button" type="button" disabled={busy || fields.length === 0} onClick={() => save(true)}>Enregistrer et publier ↗</button>
        {saved ? <span className="text-sm text-green-700" role="status">Enregistré</span> : null}
        {form.status === "published" ? <span className="text-sm">Publié · <a className="underline" href={`/f/${form.public_slug}`} target="_blank" rel="noreferrer">Ouvrir le formulaire public</a></span> : <span className="text-sm text-[var(--muted)]">Brouillon</span>}
      </div>
      {error ? <p className="auth-error" role="alert">{error}</p> : null}
    </div>
    <div className="workspace-section-heading"><div><p className="eyebrow">CONSTRUCTEUR</p><h2>Questions ({fields.length}/50)</h2></div></div>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{types.map((type) => <button key={type.value} className="file-card p-3 text-left text-sm transition hover:-translate-y-0.5" type="button" disabled={fields.length >= 50} onClick={() => addField(type.value)}>＋ Ajouter : {type.label}</button>)}</div>
    <div className="space-y-3">{fields.map((field, index) => <article key={field.id} className="file-card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><strong>Question {index + 1}</strong><div className="flex gap-2"><button className="quiet-button" type="button" disabled={index === 0} onClick={() => moveField(index, -1)} aria-label="Monter">↑</button><button className="quiet-button" type="button" disabled={index === fields.length - 1} onClick={() => moveField(index, 1)} aria-label="Descendre">↓</button><button className="quiet-button" type="button" onClick={() => removeField(field.id)}>Supprimer</button></div></div>
      <label className="block text-sm">Intitulé<input className="mt-1 w-full" value={field.label} maxLength={160} onChange={(event) => updateField(field.id, { label: event.target.value })} /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Type<select className="mt-1 w-full" value={field.type} onChange={(event) => { const type = event.target.value as FormFieldType; updateField(field.id, { type, options: type === "single_choice" || type === "multiple_choice" ? field.options?.length ? field.options : ["Option 1", "Option 2"] : undefined }); }} >{types.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={field.required} onChange={(event) => updateField(field.id, { required: event.target.checked })} /> Réponse obligatoire</label>
      </div>
      {field.type === "single_choice" || field.type === "multiple_choice" ? <label className="block text-sm">Options (une par ligne)<textarea className="mt-1 min-h-24 w-full" value={(field.options || []).join("\n")} onChange={(event) => updateField(field.id, { options: event.target.value.split("\n").slice(0, 30) })} /></label> : <label className="block text-sm">Texte indicatif<input className="mt-1 w-full" value={field.placeholder || ""} maxLength={240} onChange={(event) => updateField(field.id, { placeholder: event.target.value })} /></label>}
    </article>)}</div>
    <div className="file-card space-y-3 p-5"><p className="eyebrow">APERÇU</p><h3 className="text-xl font-semibold">{title || "Sans titre"}</h3><p className="text-sm">{description}</p>{fields.map((field) => <div key={field.id} className="space-y-1"><p className="text-sm font-medium">{field.label}{field.required ? " *" : ""}</p><p className="text-xs text-[var(--muted)]">{types.find((type) => type.value === field.type)?.label}{field.options?.length ? ` · ${field.options.join(", ")}` : ""}</p></div>)}</div>
  </section>;
}
