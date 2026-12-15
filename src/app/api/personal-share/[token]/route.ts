import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function unavailable() {
  return NextResponse.json(
    { error: "Ce lien de partage est invalide, expiré, révoqué ou arrivé à sa limite d’accès." },
    {
      status: 404,
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow, noarchive",
      },
    },
  );
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!TOKEN_PATTERN.test(token)) return unavailable();

  let supabase;
  try {
    supabase = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Service temporairement indisponible." }, { status: 503 });
  }

  const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
  const { data: share, error: resolveError } = await supabase.rpc(
    "resolve_personal_document_share",
    { p_token_hash: tokenHash, p_download_requested: wantsDownload },
  );
  if (resolveError || !share || typeof share !== "object") return unavailable();

  const wantsDownload = request.nextUrl.searchParams.get("download") === "1";
  if (wantsDownload && share.permission !== "download") {
    return NextResponse.json(
      { error: "Le propriétaire a autorisé la consultation, pas le téléchargement." },
      { status: 403, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } },
    );
  }

  const { data: file, error: fileError } = await supabase.storage
    .from("pactora-personal-documents")
    .download(String(share.storage_path));
  if (fileError || !file) return unavailable();

  const filename = String(share.original_filename ?? "document")
    .replace(/[\r\n"]/g, "_")
    .slice(0, 180);
  const encodedFilename = encodeURIComponent(filename);
  const contentType = String(share.mime_type ?? "application/octet-stream")
    .replace(/[\r\n;]/g, "");
  const disposition = wantsDownload ? "attachment" : "inline";

  return new Response(await file.arrayBuffer(), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Length": String(file.size),
      "Content-Disposition": `${disposition}; filename="document"; filename*=UTF-8''${encodedFilename}`,
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Content-Security-Policy": "frame-ancestors 'self'",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
