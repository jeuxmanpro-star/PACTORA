import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
type Context = { params: Promise<{ organizationId: string; channelId: string }> };
const columns = "id,channel_id,author_id,body,reply_to_id,edited_at,created_at";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function access(organizationId: string, channelId: string) {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  const { data: membership } = await supabase.from("organization_memberships").select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  const { data: channel } = await supabase.from("organization_chat_channels").select("id").eq("id", channelId).eq("organization_id", organizationId).maybeSingle();
  if (!channel) return { response: NextResponse.json({ error: "Salon introuvable." }, { status: 404 }) };
  return { supabase, user: auth.user, role: membership.role };
}
async function parseBody(request: Request) {
  let raw: string;
  try { raw = await request.text(); } catch { return { error: "Corps illisible.", status: 400 as const }; }
  if (new TextEncoder().encode(raw).byteLength > 12_000) return { error: "Message trop volumineux.", status: 413 as const };
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return { error: "Paramètres invalides.", status: 400 as const };
    return { value: value as Record<string, unknown> };
  } catch { return { error: "Corps JSON invalide.", status: 400 as const }; }
}
export async function GET(_request: Request, { params }: Context) {
  const { organizationId, channelId } = await params; const ctx = await access(organizationId, channelId);
  if ("response" in ctx) return ctx.response;
  const { data, error } = await ctx.supabase.from("organization_chat_messages").select(columns).eq("channel_id", channelId).order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Impossible de charger les messages." }, { status: 500 });
  return NextResponse.json({ messages: (data ?? []).reverse(), currentUserId: ctx.user.id }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function POST(request: Request, { params }: Context) {
  const { organizationId, channelId } = await params; const ctx = await access(organizationId, channelId);
  if ("response" in ctx) return ctx.response;
  const parsed = await parseBody(request); if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const message = typeof parsed.value.body === "string" ? parsed.value.body.trim() : "";
  if (!message || message.length > 8_000) return NextResponse.json({ error: "Le message doit contenir entre 1 et 8 000 caractères." }, { status: 400 });
  const replyTo = typeof parsed.value.reply_to_id === "string" && uuid.test(parsed.value.reply_to_id) ? parsed.value.reply_to_id : null;
  if (replyTo) {
    const { data: parent } = await ctx.supabase.from("organization_chat_messages").select("id").eq("id", replyTo).eq("channel_id", channelId).maybeSingle();
    if (!parent) return NextResponse.json({ error: "Message de réponse introuvable." }, { status: 400 });
  }
  const { data, error } = await ctx.supabase.from("organization_chat_messages").insert({ channel_id: channelId, author_id: ctx.user.id, body: message, reply_to_id: replyTo }).select(columns).single();
  if (error || !data) return NextResponse.json({ error: "Envoi du message impossible." }, { status: 500 });
  return NextResponse.json({ message: data }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
export async function PATCH(request: Request, { params }: Context) {
  const { organizationId, channelId } = await params; const ctx = await access(organizationId, channelId);
  if ("response" in ctx) return ctx.response;
  const parsed = await parseBody(request); if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const messageId = typeof parsed.value.message_id === "string" && uuid.test(parsed.value.message_id) ? parsed.value.message_id : "";
  const body = typeof parsed.value.body === "string" ? parsed.value.body.trim() : "";
  if (!messageId || !body || body.length > 8_000) return NextResponse.json({ error: "Message ou contenu invalide." }, { status: 400 });
  const { data, error } = await ctx.supabase.from("organization_chat_messages").update({ body, edited_at: new Date().toISOString() }).eq("id", messageId).eq("channel_id", channelId).eq("author_id", ctx.user.id).select(columns).maybeSingle();
  if (error) return NextResponse.json({ error: "Modification impossible." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Message introuvable ou vous n’en êtes pas l’auteur." }, { status: 404 });
  return NextResponse.json({ message: data }, { headers: { "Cache-Control": "private, no-store" } });
}
export async function DELETE(request: Request, { params }: Context) {
  const { organizationId, channelId } = await params; const ctx = await access(organizationId, channelId);
  if ("response" in ctx) return ctx.response;
  const parsed = await parseBody(request); if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  const messageId = typeof parsed.value.message_id === "string" && uuid.test(parsed.value.message_id) ? parsed.value.message_id : "";
  if (!messageId) return NextResponse.json({ error: "Identifiant de message invalide." }, { status: 400 });
  const { data: message } = await ctx.supabase.from("organization_chat_messages").select("id,author_id").eq("id", messageId).eq("channel_id", channelId).maybeSingle();
  if (!message) return NextResponse.json({ error: "Message introuvable." }, { status: 404 });
  const moderator = ctx.role === "owner" || ctx.role === "admin";
  if (message.author_id !== ctx.user.id && !moderator) return NextResponse.json({ error: "Vous ne pouvez pas supprimer ce message." }, { status: 403 });
  const { error } = await ctx.supabase.from("organization_chat_messages").delete().eq("id", messageId).eq("channel_id", channelId);
  if (error) return NextResponse.json({ error: "Suppression impossible." }, { status: 500 });
  return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
}
