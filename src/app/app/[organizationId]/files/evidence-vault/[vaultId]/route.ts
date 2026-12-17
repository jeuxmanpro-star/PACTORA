import { NextResponse } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ vaultId: string }> },
) {
  const { vaultId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Authentication unavailable" }, { status: 503 }); }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const { data: vault, error } = await supabase.from("signature_evidence_vaults")
    .select("id,organization_id,signature_request_id,finalization_id,snapshot_version,snapshot_payload,snapshot_canonical_json,snapshot_sha256,event_count,signer_count,created_at")
    .eq("id", vaultId).maybeSingle();
  if (error || !vault) return NextResponse.json({ error: "Evidence vault not found" }, { status: 404 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", vault.organization_id)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner","admin","manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Manager access required" }, { status: 403 });
  }

  const format = new URL(request.url).searchParams.get("format");
  const filename = `pactora-evidence-${vault.id}`;
  if (format !== "pdf") {
    return new Response(JSON.stringify({
      vault: {
        id: vault.id, snapshotVersion: vault.snapshot_version,
        snapshotSha256: vault.snapshot_sha256,
        canonicalJson: vault.snapshot_canonical_json,
        digestAlgorithm: "SHA-256", digestEncoding: "UTF-8", eventCount: vault.event_count,
        signerCount: vault.signer_count, createdAt: vault.created_at,
      },
      payload: vault.snapshot_payload,
    }, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.json"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595.28, 841.89]);
  let y = 790;
  const margin = 48;
  type EvidenceSnapshot = {
    document?: { title?: string };
    finalization?: { byteSize?: number; pageCount?: number; placedGraphicCount?: number };
    finalPdfSha256?: string;
    sourceDocumentSha256?: string;
    evidenceSha256?: string;
    signers?: Array<{
      signingOrder?: number; displayName?: string; status?: string;
      consentedAt?: string | null; consentVersion?: string | null;
      signedAt?: string | null; typedSignatureName?: string | null;
    }>;
    placements?: Array<{
      page?: number; kind?: string; signerId?: string; x?: number; y?: number;
      width?: number; height?: number; rotationDegrees?: number; required?: boolean;
    }>;
    timeline?: Array<{ occurredAt: string; type: string; signerId?: string | null }>;
  };
  const payload = vault.snapshot_payload as EvidenceSnapshot;
  const write = (value: string, strong = false, size = 9) => {
    const safe = value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, " ");
    const chunks = safe.match(/.{1,92}/g) ?? [safe];
    for (const chunk of chunks) {
      if (y < 54) { page = pdf.addPage([595.28, 841.89]); y = 790; }
      page.drawText(chunk, { x: margin, y, size, font: strong ? bold : font, color: rgb(0.12,0.15,0.2), maxWidth: 500 });
      y -= size + 6;
    }
  };
  write("PACTORA SIGN — DOSSIER DE PREUVE", true, 16);
  write("Instantané technique immuable • Version " + vault.snapshot_version, false, 9);
  y -= 8;
  write("Document : " + String(payload.document?.title ?? "Document signé"), true, 12);
  write("Référence du dossier : " + vault.id);
  write("Demande : " + vault.signature_request_id);
  write("Finalisation : " + vault.finalization_id);
  write("Créé le : " + new Date(vault.created_at).toISOString());
  write("Empreinte SHA-256 du JSON canonique UTF-8 :");
  write(vault.snapshot_sha256, true);
  y -= 8;
  write("INTÉGRITÉ DU DOCUMENT", true, 12);
  write("PDF final SHA-256 : " + String(payload.finalPdfSha256));
  write("Document source SHA-256 : " + String(payload.sourceDocumentSha256));
  write("Preuve embarquée SHA-256 : " + String(payload.evidenceSha256));
  write("Taille : " + String(payload.finalization?.byteSize) + " octets • Pages : " + String(payload.finalization?.pageCount));
  write("Éléments graphiques : " + String(payload.finalization?.placedGraphicCount));
  y -= 8;
  write("SIGNATAIRES ET CONSENTEMENTS", true, 12);
  for (const signer of (payload.signers ?? [])) {
    write(`#${signer.signingOrder} ${signer.displayName} — ${signer.status}`, true);
    write("Consentement : " + String(signer.consentedAt) + " • Version : " + String(signer.consentVersion));
    write("Signature : " + String(signer.signedAt) + " • Nom saisi : " + String(signer.typedSignatureName));
  }
  y -= 8;
  write("EMPLACEMENTS ET SIGNATURES SUR LE PDF", true, 12);
  for (const placement of (payload.placements ?? [])) {
    write(`Page ${placement.page} • ${placement.kind} • signataire ${placement.signerId}`);
    write(`Position x=${placement.x}, y=${placement.y} • taille ${placement.width} × ${placement.height} • rotation ${placement.rotationDegrees}° • obligatoire : ${placement.required ? "oui" : "non"}`);
  }
  y -= 8;
  write("CHRONOLOGIE DES ÉVÉNEMENTS", true, 12);
  for (const event of (payload.timeline ?? [])) {
    write(`${event.occurredAt} — ${event.type}`);
    if (event.signerId) write("Signataire : " + event.signerId);
  }
  y -= 8;
  write("PORTÉE ET LIMITES", true, 12);
  write("Ce dossier rassemble les éléments techniques enregistrés par Pactora : version du document, empreintes, consentements, signatures, placements et événements chronologiques.");
  write("Il ne certifie pas indépendamment l’identité ou la capacité des signataires, ne constitue pas une signature électronique qualifiée et ne fournit pas d’horodatage externe qualifié.");
  write("Pour une vérification des octets du PDF, comparez son empreinte SHA-256 à celle indiquée dans ce dossier.");
  await pdf.attach(new TextEncoder().encode(vault.snapshot_canonical_json), `pactora-evidence-${vault.id}.json`, {
    mimeType: "application/json",
    description: "Snapshot canonique complet du dossier de preuve Pactora Evidence Vault.",
  });
  const bytes = await pdf.save();
  const responseBody = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(responseBody).set(bytes);
  return new Response(responseBody, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
