import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { addPdfPageNumbers, addPdfWatermark, PdfDecorationError, type PdfNumberPosition } from "@/lib/pdf-decoration";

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
  if (membership.role === "viewer") return NextResponse.json({ error: "Votre rôle ne permet pas de modifier des documents." }, { status: 403 });

  let form: FormData;
  try { form = await request.formData(); } catch {
    return NextResponse.json({ error: "Formulaire de fichier illisible." }, { status: 400 });
  }
  const file = form.get("file");
  const operation = form.get("operation");
  if (!(file instanceof File) || (operation !== "watermark" && operation !== "page-numbers")) {
    return NextResponse.json({ error: "Choisissez un PDF et une opération valide." }, { status: 400 });
  }
  if (file.size > 30 * 1024 * 1024) return NextResponse.json({ error: "Le PDF dépasse la limite de 30 Mo." }, { status: 413 });
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const output = operation === "watermark"
      ? await addPdfWatermark(bytes, {
          text: String(form.get("text") ?? ""),
          opacity: Number(form.get("opacity") ?? 0.22),
          fontSize: Number(form.get("fontSize") ?? 48),
          rotation: Number(form.get("rotation") ?? 45),
        })
      : await addPdfPageNumbers(bytes, {
          position: String(form.get("position") ?? "bottom-center") as PdfNumberPosition,
          fontSize: Number(form.get("fontSize") ?? 11),
          startAt: Number(form.get("startAt") ?? 1),
          format: form.get("format") === "page" ? "page" : "fraction",
        });
    return new NextResponse(Buffer.from(output), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="pactora-${operation}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof PdfDecorationError) return NextResponse.json({ error: error.message }, { status: 422 });
    return NextResponse.json({ error: "Le traitement du PDF a échoué." }, { status: 422 });
  }
}
