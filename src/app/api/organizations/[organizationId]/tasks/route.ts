import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readBoundedJsonObject } from "@/lib/http/request-body";

type Context = { params: Promise<{ organizationId: string }> };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses = ["open", "in_progress", "completed", "cancelled"] as const;
const priorities = ["low", "normal", "high"] as const;

async function getAccess(organizationId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") {
    return { response: NextResponse.json({ error: "Accès refusé à cet espace." }, { status: 403 }) };
  }
  return { supabase, user: auth.user, role: membership.role };
}

async function isActiveAssignee(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, organizationId: string, userId: string | null) {
  if (!userId) return true;
  const { data } = await supabase.from("organization_memberships").select("user_id")
    .eq("organization_id", organizationId).eq("user_id", userId).eq("status", "active").neq("role", "viewer").maybeSingle();
  return Boolean(data);
}

function validDueAt(value: unknown): string | null | undefined {
  if (value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(value + "T23:59:59.999Z");
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value
    ? undefined : date.toISOString();
}

export async function GET(_request: Request, { params }: Context) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;

  const [{ data: tasks, error }, { data: memberships }, { data: events }, { data: comments, error: commentsError }] = await Promise.all([
    access.supabase.from("organization_tasks")
      .select("id,title,description,priority,status,due_at,created_at,updated_at,completed_at,created_by,assigned_to,source_workflow_id,parent_task_id")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(200),
    access.supabase.from("organization_memberships")
      .select("user_id,role").eq("organization_id", organizationId).eq("status", "active"),
    access.supabase.from("organization_task_events")
      .select("id,task_id,actor_user_id,event_type,old_values,new_values,created_at")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(300),
    access.supabase.from("organization_task_comments")
      .select("id,task_id,author_user_id,body,created_at")
      .eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(500),
  ]);
  if (error) return NextResponse.json({ error: "Impossible de charger les tâches." }, { status: 500 });

  if (commentsError) return NextResponse.json({ error: "Impossible de charger les commentaires." }, { status: 500 });
  const userIds = [...new Set([...(memberships ?? []).map((item) => item.user_id), ...(comments ?? []).map((item) => item.author_user_id)])];
  const { data: profiles } = userIds.length
    ? await access.supabase.from("profiles").select("user_id,display_name").in("user_id", userIds)
    : { data: [] as { user_id: string; display_name: string | null }[] };
  const names = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const members = (memberships ?? []).map((member) => ({
    userId: member.user_id, role: member.role, name: names.get(member.user_id) || "Membre de l’organisation",
  }));
  const commentNames = new Map((profiles ?? []).map((profile) => [profile.user_id, profile.display_name]));
  const taskComments = [...(comments ?? [])].reverse().map((comment) => ({ ...comment, author_name: commentNames.get(comment.author_user_id) || "Membre de l’organisation" }));
  return NextResponse.json({ tasks: tasks ?? [], members, events: events ?? [], comments: taskComments }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de créer une tâche." }, { status: 403 });

  const parsed = await readBoundedJsonObject(request, 8_000);
  if (parsed.kind === "too_large") return NextResponse.json({ error: "Requête trop volumineuse." }, { status: 413 });
  if (parsed.kind === "invalid") return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  const body = parsed.value;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const priority = body.priority ?? "normal";
  const assignedTo = body.assignedTo === "" || body.assignedTo === undefined ? null : body.assignedTo;
  const dueAt = validDueAt(body.dueDate);
  const parentTaskId = body.parentTaskId === "" || body.parentTaskId === undefined || body.parentTaskId === null ? null : body.parentTaskId;
  if (parentTaskId !== null && (typeof parentTaskId !== "string" || !uuid.test(parentTaskId) || parentTaskId === undefined)) {
    return NextResponse.json({ error: "Tâche parente invalide." }, { status: 422 });
  }
  if (parentTaskId && !(await access.supabase.from("organization_tasks").select("id").eq("id", parentTaskId).eq("organization_id", organizationId).maybeSingle()).data) {
    return NextResponse.json({ error: "La tâche parente doit appartenir à cette organisation." }, { status: 422 });
  }
  if (title.length < 2 || title.length > 180 || description.length > 2000
    || !priorities.includes(priority as typeof priorities[number])
    || (assignedTo !== null && (typeof assignedTo !== "string" || !uuid.test(assignedTo)))
    || dueAt === undefined) {
    return NextResponse.json({ error: "Vérifiez le titre, la priorité, l’affectation et l’échéance." }, { status: 422 });
  }
  if (!await isActiveAssignee(access.supabase, organizationId, assignedTo as string | null)) {
    return NextResponse.json({ error: "Le responsable choisi n’est pas un membre actif de cette organisation." }, { status: 422 });
  }

  const { data, error } = await access.supabase.from("organization_tasks").insert({
    organization_id: organizationId, title, description: description || null,
    priority, status: "open", due_at: dueAt, assigned_to: assignedTo, parent_task_id: parentTaskId,
    created_by: access.user.id, updated_by: access.user.id,
  }).select("id,title,description,priority,status,due_at,created_at,updated_at,completed_at,created_by,assigned_to,source_workflow_id").single();
  if (error || !data) return NextResponse.json({ error: "La création de la tâche a échoué." }, { status: 500 });
  return NextResponse.json({ task: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, { params }: Context) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
  const access = await getAccess(organizationId);
  if ("response" in access) return access.response;
  if (access.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de modifier les tâches." }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 }); }
  const taskId = body.taskId;
  if (typeof taskId !== "string" || !uuid.test(taskId)) return NextResponse.json({ error: "Tâche introuvable." }, { status: 404 });

  const update: Record<string, unknown> = { updated_by: access.user.id };
  if ("title" in body) {
    if (typeof body.title !== "string" || body.title.trim().length < 2 || body.title.trim().length > 180) {
      return NextResponse.json({ error: "Le titre doit contenir entre 2 et 180 caractères." }, { status: 422 });
    }
    update.title = body.title.trim();
  }
  if ("description" in body) {
    if (typeof body.description !== "string" || body.description.length > 2000) return NextResponse.json({ error: "Description trop longue." }, { status: 422 });
    update.description = body.description.trim() || null;
  }
  if ("priority" in body) {
    if (!priorities.includes(body.priority as typeof priorities[number])) return NextResponse.json({ error: "Priorité invalide." }, { status: 422 });
    update.priority = body.priority;
  }
  if ("status" in body) {
    if (!statuses.includes(body.status as typeof statuses[number])) return NextResponse.json({ error: "Statut invalide." }, { status: 422 });
    update.status = body.status;
  }
  if ("dueDate" in body) {
    const dueAt = validDueAt(body.dueDate);
    if (dueAt === undefined) return NextResponse.json({ error: "Date d’échéance invalide." }, { status: 422 });
    update.due_at = dueAt;
  }
  if ("parentTaskId" in body) {
    const parentTaskId = body.parentTaskId === "" || body.parentTaskId === null ? null : body.parentTaskId;
    if (parentTaskId !== null && (typeof parentTaskId !== "string" || !uuid.test(parentTaskId) || parentTaskId === taskId)) {
      return NextResponse.json({ error: "Tâche parente invalide." }, { status: 422 });
    }
    if (parentTaskId && !(await access.supabase.from("organization_tasks").select("id").eq("id", parentTaskId).eq("organization_id", organizationId).maybeSingle()).data) {
      return NextResponse.json({ error: "La tâche parente doit appartenir à cette organisation." }, { status: 422 });
    }
    update.parent_task_id = parentTaskId;
  }
  if ("assignedTo" in body) {
    const assignedTo = body.assignedTo === "" ? null : body.assignedTo;
    if (assignedTo !== null && (typeof assignedTo !== "string" || !uuid.test(assignedTo))) return NextResponse.json({ error: "Responsable invalide." }, { status: 422 });
    if (!await isActiveAssignee(access.supabase, organizationId, assignedTo as string | null)) {
      return NextResponse.json({ error: "Le responsable choisi n’est pas un membre actif de cette organisation." }, { status: 422 });
    }
    update.assigned_to = assignedTo;
  }
  if (Object.keys(update).length === 1) return NextResponse.json({ error: "Aucune modification à enregistrer." }, { status: 400 });

  const { data, error } = await access.supabase.from("organization_tasks").update(update)
    .eq("organization_id", organizationId).eq("id", taskId)
    .select("id,title,description,priority,status,due_at,created_at,updated_at,completed_at,created_by,assigned_to,source_workflow_id").maybeSingle();
  if (error) return NextResponse.json({ error: "La modification de la tâche a échoué." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Tâche introuvable ou accès insuffisant." }, { status: 404 });
  return NextResponse.json({ task: data }, { headers: { "Cache-Control": "no-store" } });
}
