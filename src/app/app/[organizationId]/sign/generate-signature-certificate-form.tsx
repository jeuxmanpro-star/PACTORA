"use client";

import { useActionState } from "react";
import Link from "next/link";
import { generateSignatureEvidenceCertificateAction, type FinalizeSignatureCertificateState } from "./actions";

const initial: FinalizeSignatureCertificateState = {};

export function GenerateSignatureCertificateForm({ organizationId, envelopeId }: { organizationId: string; envelopeId: string }) {
  const [state, action, pending] = useActionState(generateSignatureEvidenceCertificateAction, initial);
  return <form action={action} className="workspace-form">
    <input type="hidden" name="organizationId" value={organizationId} />
    <input type="hidden" name="envelopeId" value={envelopeId} />
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <p className="workspace-success" role="status">{state.success} {state.certificateId && <Link href={"/app/" + organizationId + "/sign/" + envelopeId + "/certificate"}>Télécharger le certificat</Link>}</p>}
    <button className="primary-button" type="submit" disabled={pending}>{pending ? "Vérification et génération…" : "Générer le certificat de preuve"}</button>
  </form>;
}
