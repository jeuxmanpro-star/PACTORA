import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";

type Context = { params: Promise<{ organizationId: string; taskId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: Context) {
  const { organizationId, taskId } = await params;
  if (!uuid.test(organizationId) || !uuid.test(taskId)) {
    return NextResponse.json({ error: "Tâche introuvable." }, { status: 404 });
  }
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") {
    return NextResponse.json({ error: "Accès refusé à cet espace." }, { status: 403 });
  }
  if (membership.role === "viewer") {
    return NextResponse.json({ error: "Votre rôle ne permet pas de commenter." }, { status: 403 });
  }

  const parsed = await readBoundedJsonObject(request, 8_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const body = parsed.value;
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (text.length < 1 || text.length > 4000) {
    return NextResponse.json({ error: "Un commentaire doit contenir entre 1 et 4 000 caractères." }, { status: 422 });
  }

  const { data: task } = await supabase.from("organization_tasks").select("id")
    .eq("id", taskId).eq("organization_id", organizationId).maybeSingle();
  if (!task) return NextResponse.json({ error: "Tâche introuvable." }, { status: 404 });

  const { data, error } = await supabase.from("organization_task_comments")
    .insert({ organization_id: organizationId, task_id: taskId, author_user_id: auth.user.id, body: text })
    .select("id,task_id,author_user_id,body,created_at").single();
  if (error || !data) return NextResponse.json({ error: "Le commentaire n’a pas pu être enregistré." }, { status: 500 });

  const { data: profile } = await supabase.from("profiles").select("display_name")
    .eq("user_id", auth.user.id).maybeSingle();
  return NextResponse.json({ comment: { ...data, author_name: profile?.display_name || "Membre de l’organisation" } }, {
    status: 201, headers: { "Cache-Control": "no-store" },
  });
}
