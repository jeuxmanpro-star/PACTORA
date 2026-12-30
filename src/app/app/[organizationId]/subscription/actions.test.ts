import { beforeEach, describe, expect, it, vi } from "vitest";
const { createClient, getUser, rpc, revalidatePath } = vi.hoisted(() => ({
  createClient: vi.fn(), getUser: vi.fn(), rpc: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: createClient }));
vi.mock("next/cache", () => ({ revalidatePath }));
import { updatePlatformBillingIdentityAction } from "./actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const valid = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  billingEmail: "facturation@example.com",
  legalName: "Entreprise Exemple SARL",
  countryCode: "bf",
};

describe("identité de facturation de la plateforme", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createClient.mockResolvedValue({ auth: { getUser }, rpc });
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    rpc.mockResolvedValue({ data: "account-1", error: null });
  });
  it("rejette les coordonnées invalides avant tout accès Supabase", async () => {
    const result = await updatePlatformBillingIdentityAction({}, form({ ...valid, billingEmail: "invalid" }));
    expect(result.error).toBeTruthy();
    expect(createClient).not.toHaveBeenCalled();
  });
  it("refuse une session absente sans appeler le RPC", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    const result = await updatePlatformBillingIdentityAction({}, form(valid));
    expect(result.error).toContain("Reconnectez-vous");
    expect(rpc).not.toHaveBeenCalled();
  });
  it("normalise le pays et utilise le RPC protégé par le rôle administrateur", async () => {
    const result = await updatePlatformBillingIdentityAction({}, form(valid));
    expect(result.success).toContain("journal d’audit");
    expect(rpc).toHaveBeenCalledWith("upsert_platform_billing_account", {
      target_organization_id: valid.organizationId,
      target_billing_email: valid.billingEmail,
      target_legal_name: valid.legalName,
      target_country_code: "BF",
    });
    expect(revalidatePath).toHaveBeenCalledWith("/app/" + valid.organizationId + "/subscription");
  });
  it("traduit le refus RLS/RPC sans exposer de détails internes", async () => {
    rpc.mockResolvedValue({ error: { code: "42501", message: "private policy detail" } });
    const result = await updatePlatformBillingIdentityAction({}, form(valid));
    expect(result.error).toContain("propriétaires et administrateurs");
    expect(result.error).not.toContain("private policy detail");
  });
  it("traduit les données refusées par la base", async () => {
    rpc.mockResolvedValue({ error: { code: "22023", message: "private validation detail" } });
    const result = await updatePlatformBillingIdentityAction({}, form(valid));
    expect(result.error).toContain("invalides");
    expect(result.error).not.toContain("private validation detail");
  });
  it("gère une indisponibilité de configuration sans fuite", async () => {
    createClient.mockRejectedValue(new Error("secret config"));
    const result = await updatePlatformBillingIdentityAction({}, form(valid));
    expect(result.error).toContain("pas disponible");
    expect(result.error).not.toContain("secret config");
  });
});
