import { PactImportPreview } from "./pact-import-preview";

export default async function PactImportPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
  return <PactImportPreview organizationId={organizationId} />;
}
