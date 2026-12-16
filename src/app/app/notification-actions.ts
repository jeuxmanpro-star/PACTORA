"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const notificationIdSchema = z.string().uuid();
const organizationIdSchema = z.string().uuid();

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const notificationId = notificationIdSchema.safeParse(formData.get("notificationId"));
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  if (!notificationId.success) return;

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;

  const { error } = await supabase.rpc("mark_user_notification_read", {
    target_notification_id: notificationId.data,
  });
  if (!error) {
    revalidatePath("/app");
    if (organizationId.success) {
      revalidatePath("/app/" + organizationId.data);
      revalidatePath("/app/" + organizationId.data + "/notifications");
      revalidatePath("/app/" + organizationId.data + "/contracts");
    }
  }
}

export async function markAllNotificationsReadAction(formData: FormData): Promise<void> {
  const organizationId = organizationIdSchema.safeParse(formData.get("organizationId"));
  if (!organizationId.success) return;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;

  const { error } = await supabase.rpc("mark_all_user_notifications_read", {
    target_organization_id: organizationId.data,
  });
  if (!error) {
    revalidatePath("/app");
    revalidatePath("/app/" + organizationId.data);
    revalidatePath("/app/" + organizationId.data + "/notifications");
    revalidatePath("/app/" + organizationId.data + "/contracts");
  }
}
