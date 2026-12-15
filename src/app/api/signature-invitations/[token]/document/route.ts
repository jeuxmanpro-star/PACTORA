import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const allowedMimeTypes = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    return NextResponse.json({ error: "Invitation invalide." }, { status: 404 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Le service de consultation sécurisée n'est pas configuré." }, { status: 503 });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: invitation, error: invitationError } = await adminClient.rpc(
    "get_signature_invitation_document",
    { raw_invitation_token: token },
  );
  if (invitationError || !invitation) {
    return NextResponse.json({ error: "Invitation expirée ou indisponible." }, { status: 404 });
  }

  const storagePath = invitation.document_storage_path;
  const expectedDigest = invitation.document_sha256;
  const mimeType = invitation.document_mime_type;
  if (
    typeof storagePath !== "string" ||
    typeof expectedDigest !== "string" ||
    !/^[a-f0-9]{64}$/.test(expectedDigest) ||
    typeof mimeType !== "string" ||
    !allowedMimeTypes.has(mimeType)
  ) {
    return NextResponse.json({ error: "Le document associé à cette invitation est invalide." }, { status: 422 });
  }

  const { data: file, error: downloadError } = await adminClient.storage
    .from("pactora-private-documents")
    .download(storagePath);
  if (downloadError || !file) {
    return NextResponse.json({ error: "Le document ne peut pas être consulté." }, { status: 404 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const actualDigest = createHash("sha256").update(bytes).digest("hex");
  if (actualDigest !== expectedDigest) {
    return NextResponse.json({ error: "L'intégrité du document n'a pas pu être vérifiée." }, { status: 409 });
  }

  const { error: viewedError } = await adminClient.rpc("mark_signature_invitation_document_viewed", {
    raw_invitation_token: token,
  });
  if (viewedError) {
    return NextResponse.json({ error: "L'invitation n'est plus autorisée à consulter ce document." }, { status: 409 });
  }

  const safeFilename = String(invitation.document_filename ?? "document")
    .replace(/[^A-Za-z0-9._-]/g, "_")
    .slice(0, 120) || "document";
  return new Response(bytes, {
    status: 200,
    headers: {
      "Content-Type": mimeType,
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `inline; filename="${safeFilename}"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Pragma": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Document-Verified": "true",
      "Content-Security-Policy": "sandbox; default-src 'none';",
    },
  });
}
