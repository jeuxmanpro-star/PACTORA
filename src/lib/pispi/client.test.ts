import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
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
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Fcompte.read");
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
      amountXof: "900719925474099312345", beneficiaryAlias: "merchant-alias",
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

  it("lists account aliases with the dedicated read scope", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "alias-read-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: [
        { cle: "550e8400-e29b-41d4-a716-446655440000", type: "SHID", compte: "CIC2344256727788288822", dateCreation: "2026-12-26T10:00:00Z" },
      ] }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listAliases("CIC2344256727788288822", { page: 1, size: 10 })).resolves.toEqual([
      { key: "550e8400-e29b-41d4-a716-446655440000", type: "SHID", account: "CIC2344256727788288822", createdAt: "2026-12-26T10:00:00Z" },
    ]);
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Falias.read");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/comptes/CIC2344256727788288822/alias?page=1&size=10");
  });

  it("creates and permanently deletes an alias using separate least-privilege scopes", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "alias-write-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ cle: "550e8400-e29b-41d4-a716-446655440000", type: "SHID", compte: "CIC2344256727788288822" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "alias-delete-token", expires_in: 3600 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.createAlias("CIC2344256727788288822", "SHID")).resolves.toMatchObject({
      key: "550e8400-e29b-41d4-a716-446655440000", type: "SHID",
    });
    await expect(client.deleteAlias("CIC2344256727788288822", "550e8400-e29b-41d4-a716-446655440000")).resolves.toBeUndefined();
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Falias.write");
    expect(String(fetchImpl.mock.calls[1][1]?.body)).toBe(JSON.stringify({ type: "SHID" }));
    expect(String(fetchImpl.mock.calls[2][1]?.body)).toContain("scope=piz%2Falias.delete");
    expect(fetchImpl.mock.calls[3][1]?.method).toBe("DELETE");
  });

  it("looks up an alias and returns the payee identity for explicit verification", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "alias-lookup-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({
        client: { nom: "Entreprise Démo", paysResidence: "BF", ville: "Ouagadougou", categorie: "B" },
        alias: { cle: "550e8400-e29b-41d4-a716-446655440000" },
      }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.lookupAlias("550e8400-e29b-41d4-a716-446655440000")).resolves.toEqual({
      key: "550e8400-e29b-41d4-a716-446655440000", clientName: "Entreprise Démo", country: "BF", city: "Ouagadougou", category: "B",
    });
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Fenrolement_alias.read");
  });

  it("creates invoice payment requests with mandatory two-step confirmation", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "rtp-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({
        txId: "PACTORA-INV-0001", statut: "INITIE",
        payeurAlias: "550e8400-e29b-41d4-a716-446655440001",
        payeAlias: "550e8400-e29b-41d4-a716-446655440000",
        montant: 125000, payeurNom: "Client Démo", payeurPays: "BF",
        categorie: 401, dateLimitePaiement: "2027-01-15", confirmation: true,
      }))
      .mockResolvedValueOnce(jsonResponse({ statut: "ENVOYE" }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.createInvoicePaymentRequest({
      transactionId: "PACTORA-INV-0001",
      payerAlias: "550e8400-e29b-41d4-a716-446655440001",
      payeeAlias: "550e8400-e29b-41d4-a716-446655440000",
      amountXof: 125000,
      dueDate: "2027-01-15",
      reason: "Facture FAC-0001",
      documentNumber: "FAC-0001",
    })).resolves.toMatchObject({ transactionId: "PACTORA-INV-0001", status: "INITIE", payerName: "Client Démo" });
    const body = JSON.parse(String(fetchImpl.mock.calls[1][1]?.body));
    expect(body.confirmation).toBe(true);
    expect(body.categorie).toBe("401");
    expect(body.refDocType).toBe("CINV");
    expect(body.payeAlias).toBe("550e8400-e29b-41d4-a716-446655440000");
    await expect(client.confirmPaymentRequest("PACTORA-INV-0001", true)).resolves.toMatchObject({
      transactionId: "PACTORA-INV-0001", status: "ENVOYE",
    });
    expect(JSON.parse(String(fetchImpl.mock.calls[2][1]?.body))).toEqual({ decision: true });
  });

  it("lists invoice payment requests with document and end-to-end references", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "rtp-read-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: [{
        txId: "PACTORA-INV-0042", statut: "IRREVOCABLE",
        payeurAlias: "550e8400-e29b-41d4-a716-446655440001",
        payeAlias: "550e8400-e29b-41d4-a716-446655440000",
        montant: "125000", refDocNumero: "FAC-0042",
        end2endId: "E2E-PACTORA-0042", dateLimitePaiement: "2027-01-15",
        dateDemande: "2026-12-26T12:00:00.000Z", motif: "Facture FAC-0042",
      }] }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.listPaymentRequests({ page: 1, size: 20 })).resolves.toMatchObject([{
      transactionId: "PACTORA-INV-0042",
      status: "IRREVOCABLE",
      amountXof: "125000",
      documentNumber: "FAC-0042",
      endToEndId: "E2E-PACTORA-0042",
    }]);
    expect(fetchImpl.mock.calls[1][0]).toContain("/demandes-paiements?page=1&size=20");
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Fdemande_paiement.read");
  });

  it("resolves an invoice request server-side and verifies its end-to-end payment status", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "request-read-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: {
        txId: "PACTORA-INV-0042", statut: "ENVOYE",
        montant: "125000", refDocNumero: "FAC-0042",
        end2endId: "E2E-PACTORA-0042",
      } }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "payment-read-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: { statut: "IRREVOCABLE" } }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });

    const request = await client.getPaymentRequest("PACTORA-INV-0042");
    expect(request).toMatchObject({
      transactionId: "PACTORA-INV-0042",
      status: "ENVOYE",
      documentNumber: "FAC-0042",
      endToEndId: "E2E-PACTORA-0042",
    });
    await expect(client.verifyReceivedPayment(request.endToEndId!)).resolves.toEqual({
      endToEndId: "E2E-PACTORA-0042",
      status: "IRREVOCABLE",
    });
    expect(String(fetchImpl.mock.calls[0][1]?.body)).toContain("scope=piz%2Fdemande_paiement.read");
    expect(String(fetchImpl.mock.calls[1][0])).toContain("/demandes-paiements/PACTORA-INV-0042");
    expect(String(fetchImpl.mock.calls[2][1]?.body)).toContain("scope=piz%2Fpaiement.read");
    expect(String(fetchImpl.mock.calls[3][0])).toContain("/paiements/E2E-PACTORA-0042/statuts");
  });

  it("rejects non-final statuses from the PI-SPI payment verification endpoint", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "payment-read-token", expires_in: 3600 }))
      .mockResolvedValueOnce(jsonResponse({ data: { statut: "ENVOYE" } }));
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.verifyReceivedPayment("E2E-PACTORA-0042"))
      .rejects.toThrow("Réponse PI-SPI invalide : statut de paiement inconnu.");
  });

  it("rejects malformed transaction and end-to-end references before network access", async () => {
    const fetchImpl = vi.fn();
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.getPaymentRequest("../../secret")).rejects.toThrow("Référence de demande PI-SPI invalide.");
    await expect(client.verifyReceivedPayment("bad")).rejects.toThrow("Identifiant de bout en bout PI-SPI invalide.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects invalid aliases, amount and invoice due date before sending a payment request", async () => {
    const fetchImpl = vi.fn();
    client = new PispiSandboxClient(credentials, { fetchImpl: fetchImpl as never });
    await expect(client.lookupAlias("not-an-alias")).rejects.toThrow("Alias PI-SPI invalide.");
    await expect(client.createInvoicePaymentRequest({
      transactionId: "PACTORA-INV-0002",
      payerAlias: "not-an-alias",
      payeeAlias: "550e8400-e29b-41d4-a716-446655440000",
      amountXof: 1,
      dueDate: "2027-01-15",
      reason: "Facture",
      documentNumber: "FAC-0002",
    })).rejects.toThrow("Les alias payeur et bénéficiaire doivent être des UUID PI-SPI valides.");
    await expect(client.createInvoicePaymentRequest({
      transactionId: "PACTORA-INV-0002",
      payerAlias: "550e8400-e29b-41d4-a716-446655440001",
      payeeAlias: "550e8400-e29b-41d4-a716-446655440000",
      amountXof: Number.MAX_SAFE_INTEGER + 1,
      dueDate: "2027-01-15",
      reason: "Facture",
      documentNumber: "FAC-0002",
    })).rejects.toThrow("Le montant de la demande doit être un entier positif sûr.");
    await expect(client.createInvoicePaymentRequest({
      transactionId: "PACTORA-INV-0003",
      payerAlias: "550e8400-e29b-41d4-a716-446655440001",
      payeeAlias: "merchant-123@BF",
      amountXof: 1,
      dueDate: "2027-01-15",
      reason: "Facture",
      documentNumber: "FAC-0003",
    })).rejects.toThrow("Les alias payeur et bénéficiaire doivent être des UUID PI-SPI valides.");
    await expect(client.createInvoicePaymentRequest({
      transactionId: "PACTORA-INV-0004",
      payerAlias: "550e8400-e29b-41d4-a716-446655440001",
      payeeAlias: "550e8400-e29b-41d4-a716-446655440000",
      amountXof: 1,
      dueDate: new Date().toISOString().slice(0, 10),
      reason: "Facture",
      documentNumber: "FAC-0004",
    })).rejects.toThrow("La date limite de paiement doit être future.");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects incomplete credentials", () => {
    expect(() => new PispiSandboxClient({ ...credentials, apiKey: "" })).toThrow(PispiError);
  });
});
