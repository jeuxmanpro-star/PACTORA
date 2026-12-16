"use client";

import Link from "next/link";
import { useState, useActionState } from "react";
import {
  bulkPersonalDocumentLifecycleAction,
  type PersonalDocumentDeletionState,
} from "./actions";

type DocumentItem = {
  id: string;
  title: string;
  category?: string | null;
  description?: string | null;
  expires_on?: string | null;
  purge_after?: string | null;
  status_before_trash?: string | null;
  trashed_at?: string | null;
};

const initialState: PersonalDocumentDeletionState = {};

export function PersonalBulkList({
  documents,
  mode,
}: {
  documents: DocumentItem[];
  mode: "trash" | "restore";
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [state, action, pending] = useActionState(
    bulkPersonalDocumentLifecycleAction,
    initialState,
  );
  const actionLabel = mode === "trash" ? "Mettre à la corbeille" : "Restaurer";
  const toggle = (id: string, checked: boolean) => {
    setSelected((current) => {
      if (checked) return current.length >= 100 ? current : [...current, id];
      return current.filter((value) => value !== id);
    });
  };

  return (
    <div className="personal-bulk-list">
      <form action={action} className="personal-bulk-toolbar">
        <input type="hidden" name="documentIds" value={JSON.stringify(selected)} />
        <input type="hidden" name="intent" value={mode} />
        <span aria-live="polite">{selected.length} sélectionné(s) · 100 maximum</span>
        <div>
          <button className="quiet-button" type="button" onClick={() => setSelected(documents.slice(0, 100).map((doc) => doc.id))}>
            Tout sélectionner
          </button>
          <button className="quiet-button" type="button" onClick={() => setSelected([])}>
            Effacer
          </button>
          <button className="primary-button" type="submit" disabled={pending || selected.length === 0}>
            {pending ? "Traitement…" : actionLabel}
          </button>
        </div>
      </form>
      {state.error ? <p className="auth-error" role="alert">{state.error}</p> : null}
      {state.success ? <p role="status">{state.success}</p> : null}
      <div className="file-list">
        {documents.map((document) => (
          <article className="file-card personal-bulk-card" key={document.id}>
            <label className="personal-bulk-check">
              <input
                type="checkbox"
                checked={selected.includes(document.id)}
                disabled={!selected.includes(document.id) && selected.length >= 100}
                onChange={(event) => toggle(document.id, event.target.checked)}
                aria-label={`Sélectionner ${document.title}`}
              />
            </label>
            {mode === "restore" ? (
              <div className="personal-bulk-document">
                <h3>{document.title}</h3>
                <p>{document.description ?? document.category ?? "Document personnel"} · État précédent : {document.status_before_trash === "archived" ? "archivé" : "actif"}</p>
              </div>
            ) : (
              <Link href={`/app/personal/${document.id}`} className="personal-bulk-document">
                <h3>{document.title}</h3>
                <p>{document.description ?? document.category ?? "Document personnel"}</p>
              </Link>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
