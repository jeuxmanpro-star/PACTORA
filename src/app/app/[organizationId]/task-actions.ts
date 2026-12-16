"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const createSchema = z.object({
  organizationId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  assigneeUserId: z.string().uuid(),
  dueDate: z.iso.date().optional(),
  timezone: z.string().min(1).max(100),
});

export async function createWorkspaceTaskAction(formData: FormData): Promise<void> {
  const parsed = createSchema.safeParse({
    organizationId: formData.get("organizationId"),
    title: formData.get("title"),
    description: formData.get("description") || undefined,
    priority: formData.get("priority"),
    assigneeUserId: formData.get("assigneeUserId"),
    dueDate: formData.get("dueDate") || undefined,
    timezone: formData.get("timezone"),
  });
  if (!parsed.success) {
    const organizationId = z.string().uuid().safeParse(formData.get("organizationId"));
    if (organizationId.success) redirect(`/app/${organizationId.data}/tasks?result=invalid`);
    redirect("/app");
  }

  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { redirect(`/app/${parsed.data.organizationId}/tasks?result=unavailable`); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { error } = await supabase.rpc("create_workspace_task", {
    target_organization_id: parsed.data.organizationId,
    target_title: parsed.data.title,
    target_description: parsed.data.description || null,
    target_priority: parsed.data.priority,
    target_assignee_user_id: parsed.data.assigneeUserId,
    target_due_date: parsed.data.dueDate || null,
    target_timezone: parsed.data.timezone,
  });
  if (error) {
    const result = error.code === "42501" ? "forbidden"
      : error.code === "23514" || error.code === "22023" ? "invalid"
      : "failed";
    redirect(`/app/${parsed.data.organizationId}/tasks?result=${result}`);
  }
  revalidatePath(`/app/${parsed.data.organizationId}/tasks`);
  revalidatePath(`/app/${parsed.data.organizationId}/notifications`);
  redirect(`/app/${parsed.data.organizationId}/tasks?result=created`);
}

const statusSchema = z.object({
  organizationId: z.string().uuid(),
  taskId: z.string().uuid(),
  status: z.enum(["open", "in_progress", "blocked", "completed", "cancelled"]),
});

export async function updateWorkspaceTaskStatusAction(formData: FormData): Promise<void> {
  const parsed = statusSchema.safeParse({
    organizationId: formData.get("organizationId"),
    taskId: formData.get("taskId"),
    status: formData.get("status"),
  });
  if (!parsed.success) redirect("/app");
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { error } = await supabase.rpc("update_workspace_task_status", {
    target_organization_id: parsed.data.organizationId,
    target_task_id: parsed.data.taskId,
    target_status: parsed.data.status,
  });
  if (error) {
    const result = error.code === "42501" ? "forbidden"
      : error.code === "23514" ? "transition"
      : "failed";
    redirect(`/app/${parsed.data.organizationId}/tasks?result=${result}`);
  }
  revalidatePath(`/app/${parsed.data.organizationId}/tasks`);
  redirect(`/app/${parsed.data.organizationId}/tasks?result=updated`);
}

const reassignSchema = z.object({
  organizationId: z.string().uuid(),
  taskId: z.string().uuid(),
  assigneeUserId: z.string().uuid(),
});

export async function reassignWorkspaceTaskAction(formData: FormData): Promise<void> {
  const parsed = reassignSchema.safeParse({
    organizationId: formData.get("organizationId"),
    taskId: formData.get("taskId"),
    assigneeUserId: formData.get("assigneeUserId"),
  });
  if (!parsed.success) redirect("/app");
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const { error } = await supabase.rpc("reassign_workspace_task", {
    target_organization_id: parsed.data.organizationId,
    target_task_id: parsed.data.taskId,
    target_assignee_user_id: parsed.data.assigneeUserId,
  });
  if (error) {
    const result = error.code === "42501" ? "forbidden" : "failed";
    redirect(`/app/${parsed.data.organizationId}/tasks?result=${result}`);
  }
  revalidatePath(`/app/${parsed.data.organizationId}/tasks`);
  revalidatePath(`/app/${parsed.data.organizationId}/notifications`);
  redirect(`/app/${parsed.data.organizationId}/tasks?result=assigned`);
}
