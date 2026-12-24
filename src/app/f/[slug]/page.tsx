import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { validateOrganizationFormSchema } from "@/lib/organization-forms";
import { PublicForm } from "./public-form";

export const dynamic = "force-dynamic";
type PublicFormRecord = { id: string; title: string; description: string; form_schema: unknown };

export default async function PublicFormPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-f0-9]{36}$/.test(slug)) notFound();
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { notFound(); }
  const { data, error } = await supabase.rpc("get_public_organization_form", { p_slug: slug }).maybeSingle();
  const publicForm = data as unknown as PublicFormRecord | null;
  const schema = publicForm ? validateOrganizationFormSchema(publicForm.form_schema) : null;
  if (error || !publicForm || !schema) notFound();
  return <main className="mx-auto min-h-screen max-w-2xl px-5 py-12"><div className="mb-8 flex items-center gap-2 text-sm font-semibold tracking-[.18em]"><span className="h-2 w-2 rounded-full bg-blue-500" /> PACTORA FORMS</div><PublicForm slug={slug} title={publicForm.title} description={publicForm.description} schema={schema} /></main>;
}
