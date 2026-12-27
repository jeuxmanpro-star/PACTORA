"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
  const origin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (!origin || !/^https?:\/\//i.test(origin)) return { error: "Configurez NEXT_PUBLIC_APP_URL avec le domaine HTTPS public avant de créer un circuit." };
  if (new Set(normalized.map((p) => p.email)).size !== normalized.length || new Set(normalized.map((p) => p.order)).size !== normalized.length || normalized.some((p) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) || p.name.length < 1 || p.name.length > 160 || p.order < 1 || p.order > normalized.length)) return { error: "Vérifiez les e-mails, noms et rangs uniques des signataires." };
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return { error: "Service indisponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour créer un circuit de signature." };
  const [{ data: sourceDocument }, { data: sourceVersion }] = await Promise.all([
    supabase.from("documents").select("id,status").eq("id", documentId).eq("organization_id", organizationId).maybeSingle(),
    supabase.from("document_versions")
      .select("id,document_id,mime_type,byte_size,checksum_sha256")
      .eq("id", versionId).eq("document_id", documentId).eq("organization_id", organizationId)
      .maybeSingle(),
  ]);
  if (!sourceDocument || sourceDocument.status !== "active" || !sourceVersion
    || sourceVersion.mime_type !== "application/pdf"
    || Number(sourceVersion.byte_size) < 1 || Number(sourceVersion.byte_size) > 52428800
    || !/^[a-f0-9]{64}$/.test(sourceVersion.checksum_sha256 ?? "")) {
    return { error: "Le document doit être actif et sa version doit être un PDF privé de 50 Mio maximum avec une empreinte SHA-256 vérifiée." };
  }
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
  if (sendError) return { error: "Le brouillon est créé, mais son activation a échoué. Conservez les liens ci-dessous et contactez un responsable avant toute nouvelle tentative.", invitationLinks: tokenRows.map((p) => `${p.name} — ${p.email}: ${origin}/sign/${p.token}`) };
  revalidatePath(`/app/${organizationId}/sign`);
  return { success: "Circuit activé. Copiez et transmettez chaque lien privé au signataire correspondant ; aucun e-mail automatique n’est envoyé pour le moment.", invitationLinks: tokenRows.map((p) => `${p.name} — ${p.email}: ${origin}/sign/${p.token}`) };
}


export type FinalizeSignatureCertificateState = { error?: string; success?: string; certificateId?: string };

export async function generateSignatureEvidenceCertificateAction(
  _previous: FinalizeSignatureCertificateState,
  formData: FormData,
): Promise<FinalizeSignatureCertificateState> {
  const organizationId = String(formData.get("organizationId") ?? "");
  const envelopeId = String(formData.get("envelopeId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(envelopeId)) {
    return { error: "Référence de circuit invalide." };
  }
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { return { error: "Service indisponible." }; }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Connectez-vous pour générer le certificat." };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return { error: "Accès responsable requis." };
  }

  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const { createHash } = await import("node:crypto");
  const admin = createSupabaseAdminClient();
  const { data: envelope, error: envelopeError } = await admin.from("signature_envelopes")
    .select("id,organization_id,document_id,document_version_id,title,status,signing_order,created_at,sent_at,completed_at,expires_at")
    .eq("id", envelopeId).eq("organization_id", organizationId).maybeSingle();
  if (envelopeError || !envelope || envelope.status !== "completed" || !envelope.completed_at) {
    return { error: "Le circuit doit être entièrement signé avant la génération du certificat." };
  }
  const { data: existing } = await admin.from("signature_artifacts")
    .select("id,checksum_sha256").eq("envelope_id", envelopeId).eq("artifact_type", "evidence_certificate").maybeSingle();
  if (existing) return { success: "Le certificat existe déjà. Aucun doublon n’a été créé.", certificateId: existing.id };

  const [{ data: version }, { data: participants }, { data: events }, { data: document }] = await Promise.all([
    admin.from("document_versions").select("id,storage_path,original_filename,mime_type,byte_size,checksum_sha256,version_number")
      .eq("id", envelope.document_version_id).eq("document_id", envelope.document_id).eq("organization_id", organizationId).maybeSingle(),
    admin.from("signature_participants").select("id,email,display_name,signing_order,status,signed_name,signed_at,consent_text,signature_method,viewed_at")
      .eq("envelope_id", envelopeId).eq("organization_id", organizationId).order("signing_order"),
    admin.from("signature_events").select("id,event_type,actor_user_id,metadata,occurred_at")
      .eq("envelope_id", envelopeId).order("occurred_at"),
    admin.from("documents").select("title").eq("id", envelope.document_id).eq("organization_id", organizationId).maybeSingle(),
  ]);
  if (!version || version.mime_type !== "application/pdf" || !version.checksum_sha256 || !participants?.length || !document) {
    return { error: "Le PDF source, son empreinte SHA-256 ou les preuves de signature sont incomplets." };
  }
  if (participants.some((p) => p.status !== "signed" || !p.signed_at || !p.signed_name || !p.consent_text)) {
    return { error: "Au moins un signataire ne possède pas une preuve de signature complète." };
  }
  const { data: sourceBlob, error: downloadError } = await admin.storage.from("pactora-private-documents").download(version.storage_path);
  if (downloadError || !sourceBlob) return { error: "Le PDF source privé est indisponible." };
  const sourceBytes = new Uint8Array(await sourceBlob.arrayBuffer());
  const sourceHash = createHash("sha256").update(sourceBytes).digest("hex");
  if (sourceHash !== version.checksum_sha256) return { error: "Échec d’intégrité : le PDF source ne correspond plus à son empreinte enregistrée." };

  const artifactId = randomUUID();
  const generatedAt = new Date();
  const pdf = await PDFDocument.create();
  pdf.setTitle("Certificat de preuve — " + envelope.title);
  pdf.setSubject("Dossier de preuve Pactora Sign · signature électronique simple");
  pdf.setCreator("PACTORA");
  pdf.setProducer("PACTORA Sign");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595.28, 841.89]);
  const margin = 48, width = 499;
  let y = 790;
  const line = (value: string, options: { bold?: boolean; size?: number } = {}) => {
    const size = options.size ?? 10;
    const face = options.bold ? bold : font;
    const normalized = value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "?");
    const words = normalized.split(/\s+/);
    let current = "";
    for (const word of words) {
      const next = current ? current + " " + word : word;
      if (face.widthOfTextAtSize(next, size) > width && current) {
        if (y < 55) { page = pdf.addPage([595.28, 841.89]); y = 790; }
        page.drawText(current, { x: margin, y, size, font: face, color: rgb(0.12, 0.15, 0.22) });
        y -= size + 5; current = word;
      } else current = next;
    }
    if (current) { if (y < 55) { page = pdf.addPage([595.28, 841.89]); y = 790; } page.drawText(current, { x: margin, y, size, font: face, color: rgb(0.12, 0.15, 0.22) }); y -= size + 7; }
  };
  const section = (heading: string) => { y -= 7; line(heading.toUpperCase(), { bold: true, size: 11 }); page.drawLine({ start: { x: margin, y: y + 3 }, end: { x: margin + width, y: y + 3 }, thickness: 0.7, color: rgb(0.28, 0.25, 0.55) }); y -= 8; };
  line("PACTORA SIGN", { bold: true, size: 17 });
  line("CERTIFICAT DE PREUVE DE SIGNATURE ELECTRONIQUE", { bold: true, size: 12 });
  line("Identifiant du certificat : " + artifactId);
  line("Genere le : " + generatedAt.toISOString());
  section("Document source");
  line("Document : " + document.title);
  line("Fichier : " + version.original_filename + " · version " + version.version_number);
  line("Identifiant de version : " + version.id);
  line("Type : " + version.mime_type + " · taille : " + version.byte_size + " octets");
  line("SHA-256 du PDF source : " + sourceHash);
  section("Circuit de signature");
  line("Objet : " + envelope.title);
  line("Identifiant du circuit : " + envelope.id);
  line("Ordre : " + envelope.signing_order);
  line("Cree : " + new Date(envelope.created_at).toISOString());
  line("Envoye : " + (envelope.sent_at ? new Date(envelope.sent_at).toISOString() : "non renseigne"));
  line("Termine : " + new Date(envelope.completed_at).toISOString());
  line("Echeance : " + new Date(envelope.expires_at).toISOString());
  section("Signataires et consentements");
  for (const participant of participants) {
    line(participant.signing_order + ". " + participant.signed_name + " <" + participant.email + ">", { bold: true });
    line("Nom declare : " + participant.display_name + " · statut : " + participant.status);
    line("Consultation : " + (participant.viewed_at ? new Date(participant.viewed_at).toISOString() : "non renseignee"));
    line("Signature enregistree : " + new Date(participant.signed_at).toISOString());
    line("Methode : " + (participant.signature_method ?? "non renseignee"));
    line("Consentement : " + participant.consent_text);
  }
  section("Journal des evenements");
  for (const event of events ?? []) {
    line(new Date(event.occurred_at).toISOString() + " · " + event.event_type + " · " + event.id);
  }
  section("Portee et limites");
  line("Ce certificat est un releve technique des donnees et evenements conserves par Pactora Sign.");
  line("Il ne constitue pas, a lui seul, une certification d'identite, une signature avancee ou qualifiee, ni une attestation de conformite juridique.");
  line("Le PDF source reste conserve separement et n'est pas modifie par ce certificat.");
  const pdfBytes = await pdf.save();
  if (pdfBytes.byteLength > 52428800) return { error: "Le certificat dépasse la taille maximale autorisée." };
  const certificateHash = createHash("sha256").update(pdfBytes).digest("hex");
  const storagePath = organizationId + "/" + envelopeId + "/evidence-certificate-" + artifactId + ".pdf";
  const { error: uploadError } = await admin.storage.from("pactora-private-documents")
    .upload(storagePath, pdfBytes, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: "Le certificat a été généré mais son archivage privé a échoué." };
  const { data: artifact, error: insertError } = await admin.from("signature_artifacts").insert({
    id: artifactId, organization_id: organizationId, envelope_id: envelopeId,
    artifact_type: "evidence_certificate", storage_path: storagePath,
    mime_type: "application/pdf", byte_size: pdfBytes.byteLength,
    checksum_sha256: certificateHash, source_checksum_sha256: sourceHash,
    generated_by: auth.user.id,
  }).select("id").single();
  if (insertError || !artifact) {
    await admin.storage.from("pactora-private-documents").remove([storagePath]);
    return { error: "L’archivage du certificat a échoué. Aucun certificat n’a été enregistré." };
  }
  revalidatePath("/app/" + organizationId + "/sign");
  revalidatePath("/app/" + organizationId + "/files/" + envelope.document_id);
  return { success: "Certificat de preuve généré, archivé en stockage privé et empreinte SHA-256 enregistrée.", certificateId: artifact.id };
}
