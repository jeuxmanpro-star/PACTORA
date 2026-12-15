export type SignatureEmailDelivery =
  | { status: "not_configured" }
  | { status: "sent"; providerMessageId: string }
  | { status: "failed"; errorCode: string };

export interface SignatureInvitationEmailInput {
  to: string;
  signerName: string;
  organizationName: string;
  documentTitle: string;
  invitationUrl: string;
  requestId: string;
  signerId: string;
  expiresAt: string;
  deliveryAttemptId?: string;
}

const htmlEntities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => htmlEntities[character] ?? character);
}

export async function sendSignatureInvitationEmail(
  input: SignatureInvitationEmailInput,
): Promise<SignatureEmailDelivery> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.PACTORA_FROM_EMAIL;
  if (!apiKey || !from) return { status: "not_configured" };

  const signerName = escapeHtml(input.signerName);
  const organizationName = escapeHtml(input.organizationName);
  const documentTitle = escapeHtml(input.documentTitle);
  const invitationUrl = escapeHtml(input.invitationUrl);
  const expiresAt = escapeHtml(new Date(input.expiresAt).toLocaleString("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "UTC",
  }));
  const safeSubject = input.documentTitle.replace(/[\r\n]+/g, " ").slice(0, 140);
  const subject = `Invitation à signer : ${safeSubject}`;
  const html = `<!doctype html><html lang="fr"><body style="margin:0;padding:32px;background:#f7f7f5;color:#17191d;font-family:Arial,sans-serif"><main style="max-width:600px;margin:auto;padding:32px;background:#fff;border:1px solid #e8e9ec;border-radius:12px"><p style="font-size:12px;font-weight:700;letter-spacing:.12em;color:#c9343a">PACTORA SIGN</p><h1 style="font-size:26px">Bonjour ${signerName},</h1><p>${organizationName} vous invite à consulter et signer le document suivant :</p><p style="padding:16px;background:#f7f7f5;border-radius:8px"><strong>${documentTitle}</strong></p><p style="margin:28px 0"><a href="${invitationUrl}" style="display:inline-block;padding:14px 20px;background:#17191d;color:#fff;text-decoration:none;border-radius:6px;font-weight:700">Consulter et répondre</a></p><p>Ce lien est personnel et expire le <strong>${expiresAt} UTC</strong>. Vous n'avez pas besoin de créer un compte Pactora.</p><p style="font-size:12px;color:#737982">La signature par nom saisi est une signature électronique avec traces d'audit ; elle n'est pas présentée comme une signature qualifiée.</p></main></body></html>`;
  const text = [
    `Bonjour ${input.signerName},`,
    `${input.organizationName} vous invite à consulter et signer : ${input.documentTitle}.`,
    `Ouvrir l'invitation : ${input.invitationUrl}`,
    `Expiration : ${expiresAt} UTC.`,
    "Aucun compte Pactora n'est nécessaire.",
  ].join("\n");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `pactora-signature-${input.requestId}-${input.signerId}${input.deliveryAttemptId ? `-${input.deliveryAttemptId}` : ""}`,
      },
      body: JSON.stringify({ from, to: [input.to], subject, html, text }),
      cache: "no-store",
    });
    if (!response.ok) return { status: "failed", errorCode: `http_${response.status}` };
    const result = await response.json() as { id?: unknown };
    if (typeof result.id !== "string" || result.id.length < 1 || result.id.length > 200) {
      return { status: "failed", errorCode: "invalid_provider_response" };
    }
    return { status: "sent", providerMessageId: result.id };
  } catch {
    return { status: "failed", errorCode: "network_error" };
  }
}
