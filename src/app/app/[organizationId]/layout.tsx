import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import OrganizationAccessGate from "./organization-access-gate";
import OrganizationDashboardLoading from "./loading";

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

  return (
    <Suspense fallback={<OrganizationDashboardLoading />}>
      <OrganizationAccessGate organizationId={organizationId}>
        {children}
      </OrganizationAccessGate>
    </Suspense>
  );
}
