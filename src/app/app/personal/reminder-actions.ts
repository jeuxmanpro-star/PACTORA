"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const reminderIdSchema = z.string().uuid();

export async function markPersonalDocumentReminderReadAction(formData: FormData): Promise<void> {
  const reminderId = reminderIdSchema.safeParse(formData.get("reminderId"));
  if (!reminderId.success) return;

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return;
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return;

  const { error } = await supabase.rpc("mark_personal_document_reminder_read", {
    target_reminder_id: reminderId.data,
  });
  if (!error) {
    revalidatePath("/app/personal/reminders");
    revalidatePath("/app/personal");
  }
}
