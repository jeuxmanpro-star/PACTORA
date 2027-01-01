import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createOrganizationPispiClient } from "@/lib/pispi/server-connection";
import { PispiError } from "@/lib/pispi/client";

type Context = { params: Promise<{ organizationId: string }> };
// UUID layout: 8-4-4-4-12; the variant nibble belongs to the fourth group.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statuses = new Set(["INITIE", "ANNULE", "ENVOYE", "IRREVOCABLE", "REJETE"]);

export async function GET(request: Request, { params }: Context) {
  const { organizationId } = await params;
  if (!uuid.test(organizationId)) return NextResponse.json({ error: "Organisation introuvable." }, { status: 404 });
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin"].includes(membership.role)) {
    return NextResponse.json({ error: "Réservé aux propriétaires et administrateurs." }, { status: 403 });
  }

  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? undefined;
  const sentDate = url.searchParams.get("sentDate") ?? undefined;
  const page = url.searchParams.has("page") ? Number(url.searchParams.get("page")) : undefined;
  const size = url.searchParams.has("size") ? Number(url.searchParams.get("size")) : undefined;
  if (status && !statuses.has(status)) return NextResponse.json({ error: "Statut de paiement PI-SPI invalide." }, { status: 422 });
  if (sentDate !== undefined) {
    const date = new Date(sentDate + "T00:00:00Z");
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(sentDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== sentDate) {
      return NextResponse.json({ error: "Date d’envoi PI-SPI invalide." }, { status: 422 });
    }
  }
  if (page !== undefined && (!Number.isInteger(page) || page < 1 || page > 10_000)) return NextResponse.json({ error: "Numéro de page invalide." }, { status: 422 });
  if (size !== undefined && (!Number.isInteger(size) || size < 1 || size > 100)) return NextResponse.json({ error: "Taille de page invalide." }, { status: 422 });

  let client;
  try {
    client = await createOrganizationPispiClient(supabase, organizationId);
  } catch (error) {
    const missing = error instanceof PispiError && error.message.includes("n'est enregistrée");
    return NextResponse.json({ error: missing ? error.message : "Impossible de préparer la connexion PI-SPI." }, { status: missing ? 404 : 503 });
  }
  try {
    const payments = await client.listPayments({ status: status as "INITIE" | "ANNULE" | "ENVOYE" | "IRREVOCABLE" | "REJETE" | undefined, page, size, sentDate });
    return NextResponse.json({ payments }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "La lecture des paiements PI-SPI a échoué." }, { status: 502 });
  } finally {
    await client.close();
  }
}
