import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { organizePdfPages, PDF_ORGANIZE_MAX_BYTES, PdfOrganizeError } from "@/lib/pdf-organize";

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
  if (membership.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de créer des fichiers." }, { status: 403 });

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > PDF_ORGANIZE_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Le PDF dépasse la limite de 30 Mo." }, { status: 413 });
  }
  let form: FormData;
  try { form = await request.formData(); } catch {
    return NextResponse.json({ error: "Formulaire de fichier illisible." }, { status: 400 });
  }
  const file = form.get("file");
  const rawOrder = form.get("order");
  if (!(file instanceof File) || typeof rawOrder !== "string" || rawOrder.length > 16_000) {
    return NextResponse.json({ error: "Choisissez un PDF et vérifiez l’ordre des pages." }, { status: 400 });
  }
  if (file.size > PDF_ORGANIZE_MAX_BYTES) return NextResponse.json({ error: "Le PDF dépasse la limite de 30 Mo." }, { status: 413 });

  let order: unknown;
  try { order = JSON.parse(rawOrder); } catch {
    return NextResponse.json({ error: "L’ordre des pages est illisible." }, { status: 400 });
  }
  try {
    const output = await organizePdfPages(new Uint8Array(await file.arrayBuffer()), order);
    return new NextResponse(Buffer.from(output), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="pactora-pages-organisees.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PdfOrganizeError) return NextResponse.json({ error: error.message }, { status: 422 });
    return NextResponse.json({ error: "L’organisation des pages a échoué." }, { status: 422 });
  }
}
