import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { mergePdfDocuments, PDF_MERGE_MAX_FILES, PDF_MERGE_MAX_TOTAL_BYTES, PdfMergeError } from "@/lib/pdf-merge";

export const runtime = "nodejs";

type Context = { params: Promise<{ organizationId: string }> };

export async function POST(request: Request, { params }: Context) {
  const { organizationId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  if (membership.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de créer des documents." }, { status: 403 });

  let form: FormData;
  try { form = await request.formData(); } catch {
    return NextResponse.json({ error: "Formulaire de fichiers illisible." }, { status: 400 });
  }
  const files = form.getAll("files").filter((item): item is File => item instanceof File);
  if (files.length < 2 || files.length > PDF_MERGE_MAX_FILES) {
    return NextResponse.json({ error: "Sélectionnez entre 2 et 10 fichiers PDF." }, { status: 400 });
  }
  const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
  if (totalBytes > PDF_MERGE_MAX_TOTAL_BYTES) {
    return NextResponse.json({ error: "La taille totale des PDF dépasse 30 Mo." }, { status: 413 });
  }
  try {
    const merged = await mergePdfDocuments(await Promise.all(files.map((file) => file.arrayBuffer().then((buffer) => new Uint8Array(buffer)))));
    return new NextResponse(Buffer.from(merged), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="pactora-fusion.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PdfMergeError) return NextResponse.json({ error: error.message }, { status: 422 });
    return NextResponse.json({ error: "La fusion des PDF a échoué." }, { status: 422 });
  }
}
