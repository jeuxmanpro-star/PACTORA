"use client";

import { useActionState } from "react";
import { createWorkspaceAction, type WorkspaceActionState } from "./actions";

const initialState: WorkspaceActionState = {};

export function CreateWorkspaceForm() {
  const [state, action, pending] = useActionState(createWorkspaceAction, initialState);
  return (
    <form action={action} className="workspace-form">
      <label htmlFor="workspace-name">Nom de votre organisation</label>
      <div className="workspace-form-row">
        <input id="workspace-name" name="name" placeholder="Ex. Atelier Ouaga" minLength={2} maxLength={160} required />
        <button type="submit" disabled={pending}>{pending ? "Création…" : "Créer l'espace"}</button>
      </div>
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="auth-success" role="status">{state.success}</p>}
    </form>
  );
}
