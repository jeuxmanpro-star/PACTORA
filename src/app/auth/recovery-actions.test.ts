import { beforeEach, describe, expect, it, vi } from "vitest";

const { client, redirectMock, reset, getUser, updateUser, signOut } = vi.hoisted(() => ({
  client: vi.fn(), redirectMock: vi.fn(), reset: vi.fn(), getUser: vi.fn(), updateUser: vi.fn(), signOut: vi.fn(),
}));
vi.mock("../../lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
import { requestPasswordResetAction, updatePasswordAction } from "./recovery-actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const passwords = { password: "a-new-password", passwordConfirmation: "a-new-password" };

describe("récupération de compte", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.mockResolvedValue({ auth: { resetPasswordForEmail: reset, getUser, updateUser, signOut } });
    redirectMock.mockImplementation((url: string) => { throw new Error(`REDIRECT:${url}`); });
    reset.mockResolvedValue({ error: null });
    getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
    updateUser.mockResolvedValue({ error: null });
    signOut.mockResolvedValue({ error: null });
  });

  describe("demande de lien", () => {
    it("rejette une adresse invalide avant tout appel fournisseur", async () => {
      expect((await requestPasswordResetAction({}, form({ email: "non" }))).error).toBeTruthy();
      expect(client).not.toHaveBeenCalled();
    });
    it("envoie le lien vers le callback interne de changement de mot de passe", async () => {
      const result = await requestPasswordResetAction({}, form({ email: " user@example.com " }));
      expect(result.message).toContain("Si un compte correspond");
      const [email, options] = reset.mock.calls[0];
      expect(email).toBe("user@example.com");
      const redirectTo = new URL(options.redirectTo);
      expect(redirectTo.pathname).toBe("/auth/callback");
      expect(redirectTo.searchParams.get("next")).toBe("/auth/update-password");
    });
    it("garde une réponse neutre pour les adresses inconnues et les limites fournisseur", async () => {
      const known = await requestPasswordResetAction({}, form({ email: "user@example.com" }));
      reset.mockResolvedValue({ data: {}, error: { status: 429, message: "rate limited" } });
      const throttled = await requestPasswordResetAction({}, form({ email: "ghost@example.com" }));
      expect(throttled).toEqual(known);
      expect(throttled.error).toBeUndefined();
    });
    it("signale une erreur fournisseur inattendue sans fuite", async () => {
      reset.mockResolvedValue({ data: {}, error: { status: 503, message: "internal secret" } });
      const result = await requestPasswordResetAction({}, form({ email: "user@example.com" }));
      expect(result.error).toBeTruthy();
      expect(result.error).not.toContain("internal secret");
      expect(result.message).toBeUndefined();
    });
    it("signale une panne réseau sans fuite", async () => {
      reset.mockRejectedValue(new Error("network secret"));
      const result = await requestPasswordResetAction({}, form({ email: "user@example.com" }));
      expect(result.error).toBeTruthy();
      expect(result.error).not.toContain("network secret");
      expect(result.message).toBeUndefined();
    });
    it("signale un service non configuré", async () => {
      client.mockRejectedValue(new Error("missing config"));
      expect((await requestPasswordResetAction({}, form({ email: "user@example.com" }))).error).toContain("configuré");
    });
  });

  describe("nouveau mot de passe", () => {
    it("rejette un mot de passe trop court ou une confirmation différente avant tout appel", async () => {
      expect((await updatePasswordAction({}, form({ password: "court", passwordConfirmation: "court" }))).error).toBeTruthy();
      expect((await updatePasswordAction({}, form({ ...passwords, passwordConfirmation: "another-password" }))).error).toContain("identiques");
      expect(client).not.toHaveBeenCalled();
    });
    it("refuse la modification sans session ouverte par le lien", async () => {
      getUser.mockResolvedValue({ data: { user: null }, error: null });
      const result = await updatePasswordAction({}, form(passwords));
      expect(result.error).toContain("expiré");
      expect(updateUser).not.toHaveBeenCalled();
      expect(redirectMock).not.toHaveBeenCalled();
    });
    it("modifie le mot de passe, ferme les autres sessions puis redirige", async () => {
      await expect(updatePasswordAction({}, form(passwords))).rejects.toThrow("REDIRECT:/app?password=updated");
      expect(updateUser).toHaveBeenCalledWith({ password: passwords.password });
      expect(signOut).toHaveBeenCalledWith({ scope: "others" });
    });
    it("ne révèle pas l’erreur du fournisseur et ne redirige pas", async () => {
      updateUser.mockResolvedValue({ error: { message: "internal secret" } });
      const result = await updatePasswordAction({}, form(passwords));
      expect(result.error).toBeTruthy();
      expect(result.error).not.toContain("internal secret");
      expect(signOut).not.toHaveBeenCalled();
      expect(redirectMock).not.toHaveBeenCalled();
    });
    it("redirige même si la fermeture des autres sessions échoue", async () => {
      signOut.mockRejectedValue(new Error("network secret"));
      await expect(updatePasswordAction({}, form(passwords))).rejects.toThrow("REDIRECT:/app?password=updated");
    });
    it("signale une panne réseau sans fuite", async () => {
      updateUser.mockRejectedValue(new Error("network secret"));
      const result = await updatePasswordAction({}, form(passwords));
      expect(result.error).toBeTruthy();
      expect(result.error).not.toContain("network secret");
      expect(redirectMock).not.toHaveBeenCalled();
    });
  });
});
