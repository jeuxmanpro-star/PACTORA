import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import { afterEach, describe, expect, it, vi } from "vitest";
import { PispiError, PispiSandboxClient, type PispiSandboxCredentials } from "./client";

const credentials: PispiSandboxCredentials = {
  clientId: "sandbox-client",
  clientSecret: "sandbox-secret",
  apiKey: "sandbox-api-key",
  certificatePem: "-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----",
  privateKeyPem: "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("PI-SPI sandbox client", () => {
  let client: PispiSandboxClient | null = null;
  afterEach(async () => {
    if (client) await client.close();
    client = null;
    vi.restoreAllMocks();
  });

  it("authenticates with OAuth2 and mTLS, then lists participant accounts", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600, token_type: "Bearer" }))
      .mockResolvedValueOnce(jsonResponse({ data: [
        { numero: "CIC2344256727788288822", type: "CACC", dateOuverture: "2023-02-21", statut: "OUVERT" },
        { numero: "CIC2344256727788288833", type: "SVGS", dateOuverture: "2023-03-15", statut: "BLOQUE" },
      ], meta: { total: 2 } }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listAccounts()).resolves.toEqual([
      { number: "CIC2344256727788288822", type: "CACC", openedAt: "2023-02-21", status: "OUVERT" },
      { number: "CIC2344256727788288833", type: "SVGS", openedAt: "2023-03-15", status: "BLOQUE" },
    ]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const tokenCall = fetchImpl.mock.calls[0];
    expect(String(tokenCall[0])).toContain("/oauth2/token");
    expect(String(tokenCall[1]?.body)).toContain("grant_type=client_credentials");
    const accountCall = fetchImpl.mock.calls[1];
    expect(String(accountCall[0])).toBe("https://sandbox.api.pi-bceao.com/piz/v1/comptes");
    expect((accountCall[1]?.headers as Record<string, string>).authorization).toBe("Bearer access-token");
    expect((accountCall[1]?.headers as Record<string, string>)["x-api-key"]).toBe("sandbox-api-key");
  });

  it("reuses an unexpired token and preserves the account balance as a string", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({
        numero: "CIC2344256727788288822", type: "CACC", dateOuverture: "2023-02-21",
        solde: "900719925474099312345", statut: "OUVERT", preConfirmation: false,
      }))
      .mockResolvedValueOnce(jsonResponse({ data: [] }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    const account = await client.getAccount("CIC2344256727788288822");
    expect(account.balance).toBe("900719925474099312345");
    expect(account.preConfirmation).toBe(false);
    await client.listAccounts();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("rejects unsafe numeric provider balances instead of silently rounding them", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({
        numero: "CIC2344256727788288822", type: "CACC", dateOuverture: "2023-02-21",
        solde: 9007199254740992, statut: "OUVERT",
      }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.getAccount("CIC2344256727788288822")).rejects.toThrow("Réponse PI-SPI invalide : solde.");
  });

  it("rejects malformed account numbers before any network request", async () => {
    const fetchImpl = vi.fn();
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.getAccount("../../secret")).rejects.toThrow("Numéro de compte PI-SPI invalide.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("maps authorization errors to safe messages without exposing response bodies", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600 }))
      .mockResolvedValueOnce(new Response("private provider diagnostics", { status: 403 }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listAccounts()).rejects.toMatchObject({
      message: "L'accès PI-SPI ne dispose pas du droit requis.",
      status: 403,
    });
  });

  it("rejects malformed provider account payloads", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: [{ numero: "123", type: "CACC", dateOuverture: "2023-02-31", statut: "OUVERT" }] }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listAccounts()).rejects.toThrow("Réponse PI-SPI invalide : date d'ouverture.");
  });


  it("lists outgoing payments with server-side filters and exact amount strings", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "access-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: [{
        txId: "PAY-2026-0001", statut: "IRREVOCABLE", endToEndId: "E2E-0001",
        montant: "900719925474099312345", beneficiaireAlias: "merchant-alias",
        dateEnvoi: "2026-12-26T10:00:00Z", motif: "Règlement fournisseur",
      }], meta: { total: 1, page: 1, size: 20 } }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listPayments({ status: "IRREVOCABLE", page: 1, size: 20, sentDate: "2026-12-26" })).resolves.toEqual([{
      transactionId: "PAY-2026-0001", status: "IRREVOCABLE", endToEndId: "E2E-0001",
      amountMinor: "900719925474099312345", beneficiaryAlias: "merchant-alias",
      sentAt: "2026-12-26T10:00:00Z", reason: "Règlement fournisseur",
    }]);
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/paiements?statut=IRREVOCABLE");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("dateEnvoi=2026-12-26");
  });

  it("rejects invalid payment pagination and calendar filters before network access", async () => {
    const fetchImpl = vi.fn();
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listPayments({ page: 0 })).rejects.toThrow("Numéro de page PI-SPI invalide.");
    await expect(client.listPayments({ size: 101 })).rejects.toThrow("Taille de page PI-SPI invalide.");
    await expect(client.listPayments({ sentDate: "2026-02-31" })).rejects.toThrow("Date de filtre PI-SPI invalide.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects incomplete credentials", () => {
    expect(() => new PispiSandboxClient({ ...credentials, apiKey: "" })).toThrow(PispiError);
  });
});
