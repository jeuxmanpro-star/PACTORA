import "server-only";

import { PispiError, PispiSandboxClient } from "./client";
import { decryptPispiCredentials } from "./vault";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function createOrganizationPispiClient(
  supabase: ServerClient,
  organizationId: string,
): Promise<PispiSandboxClient> {
  const { data, error } = await supabase.rpc("read_organization_pispi_credentials", {
    target_organization_id: organizationId,
  });
  if (error) throw new PispiError("Impossible de récupérer les identifiants PI-SPI.");
  const row = Array.isArray(data) ? data[0] : null;
  if (!row) throw new PispiError("Aucune connexion PI-SPI n'est enregistrée pour cette organisation.");
  const credentials = decryptPispiCredentials(organizationId, row);
  return new PispiSandboxClient(credentials);
}
