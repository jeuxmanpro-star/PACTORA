import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PDF_ROTATE_MAX_BYTES, PdfRotateError, rotatePdfPages } from "@/lib/pdf-rotate";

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
  if (contentLength > PDF_ROTATE_MAX_BYTES + 64 * 1024) {
    return NextResponse.json({ error: "Le PDF dépasse la limite de 30 Mo." }, { status: 413 });
  }
  let form: FormData;
  try { form = await request.formData(); } catch {
    return NextResponse.json({ error: "Formulaire de fichier illisible." }, { status: 400 });
  }
  const file = form.get("file");
  const pages = form.get("pages");
  const rotation = Number(form.get("rotation"));
  if (!(file instanceof File) || typeof pages !== "string" || !pages.trim() || ![90, 180, 270].includes(rotation)) {
    return NextResponse.json({ error: "Choisissez un PDF, les pages et un angle de rotation." }, { status: 400 });
  }
  if (file.size > PDF_ROTATE_MAX_BYTES) return NextResponse.json({ error: "Le PDF dépasse la limite de 30 Mo." }, { status: 413 });

  try {
    const rotated = await rotatePdfPages(new Uint8Array(await file.arrayBuffer()), pages, rotation);
    return new NextResponse(Buffer.from(rotated), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="pactora-pages-tournees.pdf"',
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PdfRotateError) return NextResponse.json({ error: error.message }, { status: 422 });
    return NextResponse.json({ error: "La rotation des pages a échoué." }, { status: 422 });
  }
}
