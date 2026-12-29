import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { getOrganizationContext } from "@/lib/supabase/organization-context";

export default async function OrganizationAccessLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;

  // Reject non-UUID route segments before they reach PostgREST's UUID casts.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(organizationId)) notFound();

  const context = await getOrganizationContext(organizationId).catch(() => redirect("/auth/sign-in?error=configuration"));

  if (context.authError || !context.user) redirect("/auth/sign-in");

  // Every organization route is deny-by-default, including pages added in the future.
  if (context.membershipError || context.membership?.status !== "active") notFound();

  return children;
}
