"use client";

import { useActionState } from "react";
import {
  uploadPersonalDocumentVersionAction,
  type PersonalDocumentActionState,
} from "../actions";

const initialState: PersonalDocumentActionState = {};

export function PersonalDocumentVersionUploadForm({ documentId }: { documentId: string }) {
  const actionWithDocument = uploadPersonalDocumentVersionAction.bind(null, documentId);
  const [state, action, pending] = useActionState(actionWithDocument, initialState);

  return (
    <form action={action} className="sales-form" encType="multipart/form-data">
      <label>
        Nouveau fichier
        <input
          name="file"
          type="file"
          accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.txt"
          required
        />
      </label>
      <p className="form-hint">
        Le fichier précédent reste conservé. Une nouvelle version reçoit son propre numéro et son empreinte SHA-256.
      </p>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
      <button className="sales-submit" type="submit" disabled={pending}>
        {pending ? "Enregistrement sécurisé…" : "Ajouter une nouvelle version"}
      </button>
    </form>
  );
}
