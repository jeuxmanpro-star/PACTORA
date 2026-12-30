import { beforeEach, describe, expect, it, vi } from "vitest";

const { client, redirectMock, signIn, signUp } = vi.hoisted(() => ({
  client: vi.fn(), redirectMock: vi.fn(), signIn: vi.fn(), signUp: vi.fn(),
}));
vi.mock("../../lib/supabase/server", () => ({ createSupabaseServerClient: client }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));
import { signInAction, signUpAction } from "./actions";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}
const credentials = { email: " user@example.com ", password: "a-good-password" };

describe("actions d’authentification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.mockResolvedValue({ auth: { signInWithPassword: signIn, signUp } });
    redirectMock.mockImplementation((url: string) => { throw new Error(`REDIRECT:${url}`); });
  });
  it("rejette les champs invalides avant tout appel fournisseur", async () => {
    expect((await signInAction({}, form({ email: "non", password: "court" }))).error).toBeTruthy();
    expect((await signUpAction({}, form({ ...credentials, fullName: " " }))).error).toBeTruthy();
    expect(client).not.toHaveBeenCalled();
  });
  it("connecte et redirige après succès", async () => {
    signIn.mockResolvedValue({ error: null });
    await expect(signInAction({}, form(credentials))).rejects.toThrow("REDIRECT:/app");
    expect(signIn).toHaveBeenCalledWith({ email: "user@example.com", password: credentials.password });
  });
  it("ne révèle pas les erreurs du fournisseur et ne redirige pas", async () => {
    signIn.mockResolvedValue({ error: { message: "internal secret" } });
    const result = await signInAction({}, form(credentials));
    expect(result.error).not.toContain("internal secret");
    expect(result.error).toBeTruthy();
    expect(redirectMock).not.toHaveBeenCalled();
  });
  it("affiche une erreur récupérable si le réseau échoue", async () => {
    signIn.mockRejectedValue(new Error("network secret"));
    const result = await signInAction({}, form(credentials));
    expect(result.error).toBeTruthy();
    expect(result.error).not.toContain("network secret");
    expect(redirectMock).not.toHaveBeenCalled();
  });
  it("confirme l’inscription en attente de validation e-mail", async () => {
    signUp.mockResolvedValue({ data: { session: null }, error: null });
    const result = await signUpAction({}, form({ ...credentials, fullName: "  Awa Traoré  " }));
    expect(result.message).toContain("e-mail");
    expect(signUp).toHaveBeenCalledWith(expect.objectContaining({ email: "user@example.com", options: expect.objectContaining({ data: { full_name: "Awa Traoré" } }) }));
    expect(redirectMock).not.toHaveBeenCalled();
  });
  it("redirige si l’inscription crée une session", async () => {
    signUp.mockResolvedValue({ data: { session: {} }, error: null });
    await expect(signUpAction({}, form({ ...credentials, fullName: "Awa" }))).rejects.toThrow("REDIRECT:/app");
  });
  it("gère une panne réseau à l’inscription sans fuite", async () => {
    signUp.mockRejectedValue(new Error("network secret"));
    const result = await signUpAction({}, form({ ...credentials, fullName: "Awa" }));
    expect(result.error).toBeTruthy();
    expect(result.error).not.toContain("network secret");
    expect(redirectMock).not.toHaveBeenCalled();
  });
  it("signale un service non configuré", async () => {
    client.mockRejectedValue(new Error("missing config"));
    expect((await signInAction({}, form(credentials))).error).toContain("configuré");
  });
});
