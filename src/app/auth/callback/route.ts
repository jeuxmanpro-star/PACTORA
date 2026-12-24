import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { safeNextPath } from "../../../lib/auth-redirect";

const emailLinkTypes = ["recovery", "signup", "email", "invite", "magiclink", "email_change"] as const;
type EmailLinkType = (typeof emailLinkTypes)[number];

function isEmailLinkType(value: string | null): value is EmailLinkType {
  return emailLinkTypes.some(type => type === value);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const code = params.get("code");
  const tokenHash = params.get("token_hash");
  const type = params.get("type");
  const next = safeNextPath(params.get("next"));
  const isRecovery = type === "recovery" || next === "/auth/update-password";
  // A failed recovery link leads back to the form that issues a new one.
  const failure = new URL(isRecovery ? "/auth/forgot-password?error=link" : "/auth/sign-in?error=confirmation", request.url);

  const usesTokenHash = Boolean(tokenHash) && isEmailLinkType(type);
  if (!code && !usesTokenHash) return NextResponse.redirect(failure);

  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return NextResponse.redirect(failure);
  }

  // `code` is the PKCE flow (same browser as the request). `token_hash` is the
  // email-template flow, which also works when the link is opened on another device.
  try {
    const { error } = code
      ? await supabase.auth.exchangeCodeForSession(code)
      : await supabase.auth.verifyOtp({ token_hash: tokenHash as string, type: type as EmailLinkType });
    if (error) return NextResponse.redirect(failure);
  } catch {
    return NextResponse.redirect(failure);
  }
  // A recovery link may only ever lead to the password form, whatever `next` says.
  return NextResponse.redirect(new URL(type === "recovery" ? "/auth/update-password" : next, request.url));
}
