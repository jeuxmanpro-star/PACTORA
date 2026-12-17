import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { buildPersonalAnalyticsCsv, isPersonalAnalyticsExportTruncated } from "@/lib/personal-analytics-csv";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const categoryNames: Record<string, string> = {
  identity: "Identité",
  education: "Études",
  employment: "Emploi",
  finance: "Finances",
  health_admin: "Administratif santé",
  housing: "Logement",
  legal: "Juridique",
  certificate: "Attestations",
  other: "Autre",
};

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  // Spreadsheet applications may execute cells beginning with formula operators.
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export async function GET() {
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Service documentaire indisponible." }, { status: 503 });
  }

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const [documentsResult, foldersResult, tagsResult, assignmentsResult] = await Promise.all([
    supabase.from("personal_documents")
      .select("id,title,category,status,expires_on,created_at,folder_id")
      .eq("owner_user_id", auth.user.id)
      .in("status", ["active", "archived", "trashed"])
      .order("created_at", { ascending: false })
      .range(0, 5000),
    supabase.from("personal_document_folders")
      .select("id,name")
      .eq("owner_user_id", auth.user.id),
    supabase.from("personal_document_tags")
      .select("id,name")
      .eq("owner_user_id", auth.user.id),
    supabase.from("personal_document_tag_assignments")
      .select("document_id,tag_id")
      .eq("owner_user_id", auth.user.id),
  ]);

  if (documentsResult.error || foldersResult.error || tagsResult.error || assignmentsResult.error) {
    return NextResponse.json({ error: "Impossible de préparer l’export du coffre." }, { status: 500 });
  }

  const documentRows = documentsResult.data ?? [];
  const documents = documentRows.slice(0, 5000);
  const folderNames = new Map((foldersResult.data ?? []).map((folder) => [folder.id, folder.name]));
  const tagNames = new Map((tagsResult.data ?? []).map((tag) => [tag.id, tag.name]));
  const tagsByDocument = new Map<string, string[]>();
  const includedIds = new Set(documents.map((document) => document.id));
  for (const assignment of assignmentsResult.data ?? []) {
    if (!includedIds.has(assignment.document_id)) continue;
    const tag = tagNames.get(assignment.tag_id);
    if (!tag) continue;
    const current = tagsByDocument.get(assignment.document_id) ?? [];
    current.push(tag);
    tagsByDocument.set(assignment.document_id, current);
  }

  const rows = [
    ["Identifiant", "Titre", "Catégorie", "Statut", "Date d’expiration", "Créé le", "Dossier", "Étiquettes"],
    ...documents.map((document) => [
      document.id,
      document.title,
      categoryNames[document.category] ?? document.category,
      document.status,
      document.expires_on,
      document.created_at,
      document.folder_id ? folderNames.get(document.folder_id) ?? "Dossier indisponible" : "",
      (tagsByDocument.get(document.id) ?? []).sort((a, b) => a.localeCompare(b, "fr")).join(" | "),
    ]),
  ];
  const csv = "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
  const date = new Date().toISOString().slice(0, 10);
  const truncated = isPersonalAnalyticsExportTruncated(documentRows.length);

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="pactora-coffre-${date}.csv"`,
      "Cache-Control": "private, no-store, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Pactora-Export-Truncated": truncated ? "true" : "false",
      "X-Pactora-Export-Limit": "5000",
    },
  });
}
