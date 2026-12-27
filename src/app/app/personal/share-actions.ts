"use server";

import { createHash, randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type PersonalShareActionState = {
  error?: string;
  url?: string;
};

const createShareSchema = z.object({
  documentId: z.string().uuid(),
  versionId: z.string().uuid(),
  permission: z.enum(["view", "download"]),
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function createPersonalDocumentShareAction(
  _previous: PersonalShareActionState,
  formData: FormData,
): Promise<PersonalShareActionState> {
  const parsed = createShareSchema.safeParse({
    documentId: formData.get("documentId"),
    versionId: formData.get("versionId"),
    permission: formData.get("permission"),
    expiresOn: formData.get("expiresOn"),
  });
  if (!parsed.success) return { error: "Vérifiez la version, les permissions et la date d’expiration." };

  const expiresAt = new Date(`${parsed.data.expiresOn}T23:59:59.999Z`);
  const now = Date.now();
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= now ||
      expiresAt.getTime() > now + 30 * 24 * 60 * 60 * 1000) {
    return { error: "Le lien doit expirer dans les 30 prochains jours." };
  }

  let session;
  try {
    session = await createSupabaseServerClient();
  } catch {
    return { error: "Le service de partage est indisponible." };
  }
  const { data: auth } = await session.auth.getUser();
  if (!auth.user) return { error: "Reconnectez-vous pour créer un lien de partage." };

  const { data: document } = await session.from("personal_documents")
    .select("id,status")
    .eq("id", parsed.data.documentId)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (!document || document.status !== "active") {
    return { error: "Ce document est introuvable ou archivé." };
  }

  const { data: version } = await session.from("personal_document_versions")
    .select("id")
    .eq("id", parsed.data.versionId)
    .eq("document_id", document.id)
    .eq("owner_user_id", auth.user.id)
    .maybeSingle();
  if (!version) return { error: "Cette version n’appartient pas à ce document." };

  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return { error: "Le service sécurisé de partage n’est pas configuré." };
  }

  const { data: createdShare, error } = await admin.from("personal_document_shares").insert({
    owner_user_id: auth.user.id,
    document_id: document.id,
    version_id: version.id,
    token_hash: tokenHash,
    permission: parsed.data.permission,
    expires_at: expiresAt.toISOString(),
    max_access_count: 20,
  }).select("id").single();
  if (error || !createdShare) return { error: "Impossible de créer ce lien de partage." };

  const { error: auditError } = await admin.from("personal_document_share_events").insert({
    share_id: createdShare.id,
    owner_user_id: auth.user.id,
    document_id: document.id,
    event_type: "created",
  });
  if (auditError) {
    await admin.from("personal_document_shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", createdShare.id);
    return { error: "Le lien n’a pas pu être enregistré dans l’historique sécurisé." };
  }

  revalidatePath(`/app/personal/${document.id}`);
  return { url: `/share/personal/${token}` };
}

export async function revokePersonalDocumentShareAction(formData: FormData): Promise<void> {
  const shareId = z.string().uuid().safeParse(formData.get("shareId"));
  const documentId = z.string().uuid().safeParse(formData.get("documentId"));
  if (!shareId.success || !documentId.success) return;

  let session;
  try {
    session = await createSupabaseServerClient();
  } catch {
    return;
  }
  const { data: auth } = await session.auth.getUser();
  if (!auth.user) return;

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return;
  }
  const { data: revokedShare } = await admin.from("personal_document_shares")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", shareId.data)
    .eq("document_id", documentId.data)
    .eq("owner_user_id", auth.user.id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  if (revokedShare) {
    await admin.from("personal_document_share_events").insert({
      share_id: revokedShare.id,
      owner_user_id: auth.user.id,
      document_id: documentId.data,
      event_type: "revoked",
    });
  }
  revalidatePath(`/app/personal/${documentId.data}`);
}
