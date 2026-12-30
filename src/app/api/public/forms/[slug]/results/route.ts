import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context = { params: Promise<{ slug: string }> };
export async function GET(_request: Request, { params }: Context) {
  const { slug } = await params;
  if (!/^[a-f0-9]{36}$/.test(slug)) return NextResponse.json({ error: "Résultats introuvables." }, { status: 404 });
  let supabase; try { supabase = await createSupabaseServerClient(); } catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }
  const { data, error } = await supabase.rpc("get_public_organization_form_results", { p_slug: slug });
  if (error) return NextResponse.json({ error: "Les résultats publics ne sont pas disponibles." }, { status: 404 });
  return NextResponse.json({ results: data ?? [] }, { headers: { "Cache-Control": "public, max-age=30, stale-while-revalidate=60" } });
}
