import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type Context = { params: Promise<{ entryId: string }> };

export async function GET(request: Request, { params }: Context) {
  const { entryId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(entryId)) {
    return NextResponse.json({ error: "Opération introuvable." }, { status: 404 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const url = new URL(request.url);
  const rawLimit = url.searchParams.get("limit");
  const rawOffset = url.searchParams.get("offset");
  const limit = rawLimit === null ? 25 : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);

  if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isInteger(offset) || offset < 0 || offset > 10000) {
    return NextResponse.json({ error: "Pagination invalide." }, { status: 400 });
  }

  const { data, error, count } = await supabase
    .from("personal_financial_entry_events")
    .select("id, entry_id, event_type, before_data, after_data, occurred_at", { count: "exact" })
    .eq("user_id", auth.user.id)
    .eq("entry_id", entryId)
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return NextResponse.json(
      { error: "Impossible de charger l'historique de cette opération." },
      { status: 500 },
    );
  }

  return NextResponse.json(
    { events: data ?? [], total: count ?? 0, limit, offset, hasMore: offset + (data?.length ?? 0) < (count ?? 0) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
