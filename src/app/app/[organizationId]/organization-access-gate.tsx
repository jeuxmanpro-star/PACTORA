import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getOrganizationContext } from "@/lib/supabase/organization-context";

/**
 * Keep tenant authorization at the organization route boundary.
 * This async Server Component is placed inside a Suspense boundary by the
 * layout so the workspace shell can show its branded fallback immediately.
 */
export default async function OrganizationAccessGate({
  organizationId,
  children,
}: {
  organizationId: string;
  children: ReactNode;
}) {
  const context = await getOrganizationContext(organizationId).catch(() =>
    redirect("/auth/sign-in?error=configuration"),
  );

  if (context.authError || !context.user) redirect("/auth/sign-in");
  if (context.membershipError || context.membership?.status !== "active") notFound();

  return children;
}
