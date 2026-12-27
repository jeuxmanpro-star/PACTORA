import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function hasValidCronSecret(request: Request, secret: string): boolean {
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return NextResponse.json({ error: "Scheduled personal document purge is not configured." }, { status: 503 });
  if (!hasValidCronSecret(request, cronSecret)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Scheduled personal document purge is not configured." }, { status: 503 });
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: expired, error: queryError } = await supabase
    .from("personal_documents")
    .select("id,owner_user_id")
    .in("status", ["trashed", "deletion_pending"])
    .lte("purge_after", new Date().toISOString())
    .order("purge_after", { ascending: true })
    .limit(10);
  if (queryError) {
    console.error("Personal recycle-bin candidate lookup failed:", queryError.code);
    return NextResponse.json({ error: "Personal document purge lookup failed." }, { status: 500 });
  }

  let deleted = 0;
  let failed = 0;
  let objectsRemoved = 0;
  for (const document of expired ?? []) {
    const { data: prepared, error: prepareError } = await supabase.rpc("prepare_personal_document_deletion", {
      p_owner_user_id: document.owner_user_id,
      p_document_id: document.id,
    });
    if (prepareError || !prepared || typeof prepared !== "object" || !("storage_paths" in prepared)) {
      failed += 1;
      continue;
    }
    const paths = prepared.storage_paths;
    if (!Array.isArray(paths) || paths.length > 10000 || paths.some((path) =>
      typeof path !== "string" ||
      !path.startsWith(`${document.owner_user_id}/${document.id}/`) ||
      path.split("/").length !== 4 ||
      path.split("/").some((segment) => !segment || segment === "." || segment === "..")
    )) {
      failed += 1;
      continue;
    }

    let removeFailed = false;
    for (let offset = 0; offset < paths.length; offset += 100) {
      const { error } = await supabase.storage.from("pactora-personal-documents").remove(paths.slice(offset, offset + 100));
      if (error) { removeFailed = true; break; }
      objectsRemoved += Math.min(100, paths.length - offset);
    }
    if (removeFailed) { failed += 1; continue; }

    const { error: completeError } = await supabase.rpc("complete_personal_document_deletion", {
      p_owner_user_id: document.owner_user_id,
      p_document_id: document.id,
    });
    if (completeError) { failed += 1; continue; }
    deleted += 1;
  }

  return NextResponse.json({
    ok: failed === 0,
    candidates: expired?.length ?? 0,
    deleted,
    failed,
    objectsRemoved,
    limit: 10,
  }, { status: failed === 0 ? 200 : 207 });
}
