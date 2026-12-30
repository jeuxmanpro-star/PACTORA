"use client";

import { useActionState } from "react";
import Link from "next/link";
import { generateSignedDocumentAction, type GenerateSignedDocumentState } from "./actions";

const initial: GenerateSignedDocumentState = {};

export function GenerateSignedDocumentForm({ organizationId, envelopeId }: { organizationId: string; envelopeId: string }) {
  const [state, action, pending] = useActionState(generateSignedDocumentAction, initial);
  return (
    <form action={action} className="workspace-form">
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="envelopeId" value={envelopeId} />
      {state.error && <p className="auth-error" role="alert">{state.error}</p>}
      {state.success && <p className="workspace-success" role="status">{state.success} {state.artifactId && <Link href={"/app/" + organizationId + "/sign/" + envelopeId + "/signed-document"}>Télécharger le PDF signé</Link>}</p>}
      <button className="primary-button" type="submit" disabled={pending}>{pending ? "Assemblage du PDF signé…" : "Assembler le PDF signé avec les signatures manuscrites"}</button>
    </form>
  );
}
