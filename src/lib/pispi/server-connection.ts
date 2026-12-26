import "server-only";

import { PispiError, PispiSandboxClient } from "./client";
import { decryptPispiCredentials } from "./vault";
import type { createSupabaseServerClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createSupabaseServerClient>>;

export async function createOrganizationPispiClient(
  supabase: ServerClient,
  organizationId: string,
): Promise<PispiSandboxClient> {
  const { data, error } = await supabase.from("organization_bank_connections")
    .select("credentials_ciphertext,encryption_iv,encryption_tag,encryption_version")
    .eq("organization_id", organizationId)
    .eq("provider", "pi_spi")
    .maybeSingle();
  if (error) throw new PispiError("Impossible de récupérer les identifiants PI-SPI.");
  if (!data) throw new PispiError("Aucune connexion PI-SPI n'est enregistrée pour cette organisation.");
  const credentials = decryptPispiCredentials(organizationId, data);
  return new PispiSandboxClient(credentials);
}
