"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { uploadDocumentAction, type UploadDocumentState } from "./actions";

const initialState: UploadDocumentState = {};

export function UploadDocumentForm({ organizationId, onSuccess }: { organizationId: string; onSuccess?: () => void }) {
  const [state, action, pending] = useActionState(uploadDocumentAction, initialState);
  const handledSuccess = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (pending) { handledSuccess.current = undefined; return; }
    if (state.success && handledSuccess.current !== state.success) {
      handledSuccess.current = state.success;
      onSuccess?.();
    }
  }, [state.success, pending, onSuccess]);
  return <form action={action} className="sales-form" encType="multipart/form-data">
    <input type="hidden" name="organizationId" value={organizationId} />
    <div className="sales-form-grid">
      <label>Titre du document<input name="title" minLength={1} maxLength={200} required placeholder="Ex. Contrat fournisseur" /></label>
      <label>Type<select name="documentType" defaultValue="other"><option value="quote">Devis</option><option value="invoice">Facture</option><option value="receipt">Reçu</option><option value="contract">Contrat</option><option value="purchase_order">Bon de commande</option><option value="delivery_note">Bon de livraison</option><option value="identity">Pièce d&apos;identité</option><option value="other">Autre</option></select></label>
    </div>
    <label>Fichier (PDF, image, Office ou texte · 50 Mio maximum)<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.pptx,.txt" required /></label>
    {state.error && <p className="auth-error" role="alert">{state.error}</p>}
    {state.success && <div className="auth-success" role="status"><p>{state.success}</p>{state.documentId && <Link href={`/app/${organizationId}/files/${state.documentId}`}>Ouvrir le document ↗</Link>}</div>}
    <button className="sales-submit vault-submit" data-glass-host="" type="submit" disabled={pending}><GlassLayer material="tinted" tint={0.22} optics={{ refraction: 1.15, rimShine: 0.42 }}/><span>{pending ? "Téléversement sécurisé…" : "Ajouter au coffre privé"}</span><span aria-hidden="true">↗</span></button>
  </form>;
}
