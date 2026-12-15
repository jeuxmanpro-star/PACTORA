import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type SignatureInvitationEmailPayload = {
  recipientEmail: string;
  signerName: string;
  documentTitle: string;
  organizationName: string;
  invitationUrl: string;
  expiresAt: string;
  signingOrder: number;
};

function encryptionKey(): Buffer {
  const value = process.env.PACTORA_EMAIL_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("PACTORA_EMAIL_ENCRYPTION_KEY must be a 32-byte hexadecimal key.");
  }
  return Buffer.from(value, "hex");
}

export function encryptSignatureEmailPayload(payload: SignatureInvitationEmailPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptSignatureEmailPayload(value: string): SignatureInvitationEmailPayload {
  const [version, ivValue, tagValue, encryptedValue, extra] = value.split(".");
  if (version !== "v1" || !ivValue || !tagValue || !encryptedValue || extra) {
    throw new Error("Invalid encrypted invitation payload.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivValue, "base64url"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  const clear = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  const parsed = JSON.parse(clear) as SignatureInvitationEmailPayload;
  if (!parsed.recipientEmail || !parsed.invitationUrl || !parsed.signerName) {
    throw new Error("Invalid invitation payload content.");
  }
  return parsed;
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
}

export async function sendSignatureInvitationEmail(
  payload: SignatureInvitationEmailPayload,
  idempotencyKey: string,
  emailKind: "invitation" | "reminder" = "invitation",
): Promise<{ id: string }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.PACTORA_EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error("email_provider_not_configured");
  }

  const signer = escapeHtml(payload.signerName);
  const document = escapeHtml(payload.documentTitle);
  const organization = escapeHtml(payload.organizationName);
  const expires = escapeHtml(new Date(payload.expiresAt).toLocaleString("fr-FR", {
    dateStyle: "long", timeStyle: "short", timeZone: "UTC",
  }));
  const link = escapeHtml(payload.invitationUrl);
  const subject = `${emailKind === "reminder" ? "Rappel : " : "Action requise : "}signature du document « ${payload.documentTitle} »`;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;background:#f5f5f2;padding:32px 12px;font-family:Arial,sans-serif;color:#191919"><main style="max-width:600px;margin:auto;background:#fff;border:1px solid #e7e7e2;border-radius:18px;padding:32px"><p style="font-size:12px;letter-spacing:2px;font-weight:bold;color:#666">PACTORA SIGN · ${organization}</p><h1 style="font-size:24px">Bonjour ${signer},</h1><p>${emailKind === "reminder" ? "Petit rappel : votre signature est toujours attendue pour le document" : "Vous êtes invité(e) à signer le document"} <strong>${document}</strong>.</p><p>Votre passage correspond à l'étape ${payload.signingOrder} du circuit. Si d'autres personnes vous précèdent, votre accès s'activera automatiquement après leur signature.</p><p style="margin:28px 0"><a href="${link}" style="display:inline-block;background:#171717;color:#fff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:bold">Consulter et signer le document</a></p><p style="font-size:13px;color:#666">Ce lien est personnel. Il expire le ${expires} (UTC). Ne le transférez pas.</p><p style="font-size:12px;color:#888">Si vous n'attendez pas cette demande, vous pouvez ignorer ce message.</p></main></body></html>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({
      from,
      to: [payload.recipientEmail],
      subject,
      html,
      text: `Bonjour ${payload.signerName}, ${emailKind === "reminder" ? "rappel : votre signature est toujours attendue pour" : "vous êtes invité(e) à signer"} « ${payload.documentTitle} » pour ${payload.organizationName}. Votre étape : ${payload.signingOrder}. Lien personnel : ${payload.invitationUrl}. Expiration : ${payload.expiresAt}.`,
    }),
    cache: "no-store",
  });
  const body = await response.json().catch(() => ({})) as { id?: string; message?: string; name?: string };
  if (!response.ok || !body.id) {
    const code = response.status === 429 ? "provider_rate_limited"
      : response.status >= 500 ? "provider_unavailable"
      : "provider_rejected";
    throw new Error(code);
  }
  return { id: body.id };
}
