"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type CreateEnvelopeState = { error?: string; success?: string; invitationLinks?: string[] };

export async function createAndSendSignatureEnvelopeAction(
  _previous: CreateEnvelopeState,
  formData: FormData,
): Promise<CreateEnvelopeState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const documentId = String(formData.get("documentId") ?? "");
  const versionId = String(formData.get("versionId") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const message = String(formData.get("message") ?? "").trim();
  const order = String(formData.get("order") ?? "parallel");
  const expiresAt = String(formData.get("expiresAt") ?? "");
  let participants: Array<{ email: string; name: string; order: number }>;
  try { participants = JSON.parse(String(formData.get("participants") ?? "[]")); }
  catch { return { error: "La liste des signataires doit être un JSON valide." }; }
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(documentId) || !/^[0-9a-f-]{36}$/i.test(versionId)) return { error: "Référence d’organisation ou de document invalide." };
  if (!title || title.length > 200 || !["parallel", "sequential"].includes(order)) return { error: "Titre ou ordre de signature invalide." };
  if (!Array.isArray(participants) || participants.length < 1 || participants.length > 20) return { error: "Ajoutez de 1 à 20 signataires." };
  if (participants.some((p) => !p || typeof p.email !== "string" || typeof p.name !== "string" || !Number.isInteger(p.order))) return { error: "Chaque signataire doit avoir un nom, un e-mail et un rang numérique." };
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now() || expiry.getTime() > Date.now() + 90 * 86400000) return { error: "Choisissez une échéance dans les 90 prochains jours." };
  const normalized = participants.map((p) => ({ email: p.email.trim().toLowerCase(), name: p.name.trim(), order: p.order }));
  if (new Set(normalized.map((p) => p.email)).size !== normalized.length || new Set(normalized.map((p) => p.order)).size !== normalized.length || normalized.some((p) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) || p.name.length < 1 || p.name.length > 160 || p.order < 1 || p.order > normalized.length)) return { error: "Vérifiez les e-mails, noms et rangs uniques des signataires." };
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return { error: "Service indisponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour créer un circuit de signature." };
  const tokenRows = normalized.map((p) => {
    const token = randomBytes(32).toString("base64url");
    return { ...p, token, token_hash: createHash("sha256").update(token).digest("hex") };
  });
  const { data: envelopeId, error } = await supabase.rpc("create_signature_envelope", {
    target_organization_id: organizationId,
    target_document_id: documentId,
    target_version_id: versionId,
    target_title: title,
    target_message: message || null,
    target_expires_at: expiry.toISOString(),
    target_signing_order: order,
    target_participants: tokenRows.map(({ email, name, order: participantOrder, token_hash }) => ({ email, name, order: participantOrder, token_hash })),
  });
  if (error || typeof envelopeId !== "string") return { error: error?.code === "42501" ? "Seuls les responsables de l’organisation peuvent créer un circuit." : "Impossible de créer le circuit. Vérifiez le document, sa version et les droits d’accès." };
  const { error: sendError } = await supabase.rpc("send_signature_envelope", { target_organization_id: organizationId, target_envelope_id: envelopeId });
  if (sendError) return { error: "Le brouillon est créé, mais son envoi a échoué. Réessayez depuis le registre des signatures." };
  revalidatePath(`/app/${organizationId}/sign`);
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (!origin) return { success: "Circuit envoyé. Configurez NEXT_PUBLIC_APP_URL pour générer les liens partageables.", invitationLinks: [] };
  return { success: "Circuit envoyé. Copiez et transmettez chaque lien au signataire correspondant.", invitationLinks: tokenRows.map((p) => `${p.name} — ${p.email}: ${origin}/sign/${p.token}`) };
}
