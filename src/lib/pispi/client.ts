import "server-only";

import { Agent, fetch as undiciFetch } from "undici";

const SANDBOX_TOKEN_URL = "https://piz-simulateur-business-dev.auth.eu-west-1.amazoncognito.com/oauth2/token";
const SANDBOX_API_URL = "https://sandbox.api.pi-bceao.com/piz/v1";
const REQUEST_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BYTES = 1_000_000;

export type PispiSandboxCredentials = {
  clientId: string;
  clientSecret: string;
  apiKey: string;
  certificatePem: string;
  privateKeyPem: string;
};

export type PispiAccount = {
  number: string;
  type: string;
  openedAt: string;
  status: "OUVERT" | "BLOQUE" | "CLOTURE" | string;
};

export type PispiAccountDetails = PispiAccount & {
  balance?: string;
  preConfirmation?: boolean;
};

type TokenResponse = { access_token?: unknown; expires_in?: unknown; token_type?: unknown };
type AccountResponse = { data?: unknown; meta?: unknown };
type PaymentResponse = { data?: unknown; meta?: unknown };

export type PispiPayment = {
  transactionId: string;
  status: string;
  endToEndId?: string;
  amountXof: string;
  beneficiaryAlias?: string;
  sentAt?: string;
  reason?: string;
};
export type PispiAlias = {
  key: string;
  type: "SHID" | "MCOD" | string;
  account: string;
  createdAt?: string;
};

export type PispiAliasLookup = {
  key: string;
  clientName: string;
  country: string;
  city?: string;
  category: string;
};

export type PispiPaymentRequest = {
  transactionId: string;
  status: string;
  payerAlias?: string;
  payeeAlias?: string;
  amountXof?: string;
  payerName?: string;
  payerCountry?: string;
  dueDate?: string;
  createdAt?: string;
  reason?: string;
  documentNumber?: string;
  endToEndId?: string;
};

type AccountDetailsResponse = {
  numero?: unknown;
  type?: unknown;
  dateOuverture?: unknown;
  solde?: unknown;
  statut?: unknown;
  preConfirmation?: unknown;
};

type FetchLike = typeof undiciFetch;

export class PispiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "PispiError";
  }
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new PispiError("Réponse PI-SPI invalide : " + label + ".");
  return value.trim();
}

function parseAccount(value: unknown): PispiAccount {
  if (!value || typeof value !== "object") throw new PispiError("Réponse PI-SPI invalide : compte.");
  const row = value as Record<string, unknown>;
  const number = requiredString(row.numero, "numéro de compte");
  const type = requiredString(row.type, "type de compte");
  const openedAt = requiredString(row.dateOuverture, "date d'ouverture");
  const parsedDate = new Date(openedAt + "T00:00:00Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(openedAt) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== openedAt) {
    throw new PispiError("Réponse PI-SPI invalide : date d'ouverture.");
  }
  return { number, type, openedAt, status: requiredString(row.statut, "statut") };
}

export class PispiSandboxClient {
  private readonly dispatcher: Agent;
  private readonly fetchImpl: FetchLike;
  private readonly tokens = new Map<string, { value: string; expiresAt: number }>();
  private closed = false;

  constructor(
    private readonly credentials: PispiSandboxCredentials,
    options: { fetchImpl?: FetchLike } = {},
  ) {
    for (const [key, value] of Object.entries(credentials)) {
      if (typeof value !== "string" || !value.trim()) throw new PispiError("Configuration PI-SPI incomplète : " + key + ".");
    }
    this.fetchImpl = options.fetchImpl ?? undiciFetch;
    this.dispatcher = new Agent({
      connect: {
        cert: credentials.certificatePem,
        key: credentials.privateKeyPem,
        rejectUnauthorized: true,
      },
      connectTimeout: REQUEST_TIMEOUT_MS,
    });
  }

  private async requestJson<T>(url: string, init: Parameters<FetchLike>[1]): Promise<T> {
    if (this.closed) throw new PispiError("Le connecteur PI-SPI est fermé.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
        dispatcher: this.dispatcher,
      });
      if (!response.ok) {
        const message = response.status === 401 ? "Accès PI-SPI refusé : vérifiez les autorisations et certificats."
          : response.status === 403 ? "L'accès PI-SPI ne dispose pas du droit requis."
          : response.status === 404 ? "Compte PI-SPI introuvable."
          : response.status === 429 ? "Limite de requêtes PI-SPI atteinte. Réessayez plus tard."
          : response.status >= 500 ? "Le service PI-SPI est temporairement indisponible."
          : "La requête PI-SPI a été refusée.";
        throw new PispiError(message, response.status);
      }
      if (response.status === 204) return undefined as T;
      const declaredLength = Number(response.headers.get("content-length") ?? 0);
      if (declaredLength > MAX_RESPONSE_BYTES) throw new PispiError("Réponse PI-SPI trop volumineuse.");
      const reader = response.body?.getReader();
      if (!reader) throw new PispiError("Réponse PI-SPI vide.");
      const decoder = new TextDecoder();
      let text = "";
      let received = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        received += chunk.value.byteLength;
        if (received > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new PispiError("Réponse PI-SPI trop volumineuse.");
        }
        text += decoder.decode(chunk.value, { stream: true });
      }
      text += decoder.decode();
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new PispiError("Réponse PI-SPI illisible.");
      }
    } catch (error) {
      if (error instanceof PispiError) throw error;
      if (error instanceof Error && error.name === "AbortError") throw new PispiError("Délai de réponse PI-SPI dépassé.");
      throw new PispiError("Connexion PI-SPI impossible.");
    } finally {
      clearTimeout(timeout);
    }
  }

  private async accessToken(scope: string): Promise<string> {
    if (!/^piz\/[a-z_]+\.(?:read|write|delete)$/.test(scope)) {
      throw new PispiError("Permission PI-SPI non reconnue.");
    }
    const cached = this.tokens.get(scope);
    if (cached && cached.expiresAt > Date.now() + 60_000) return cached.value;
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.credentials.clientId,
      client_secret: this.credentials.clientSecret,
      scope,
    });
    const result = await this.requestJson<TokenResponse>(SANDBOX_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: body.toString(),
    });
    const value = requiredString(result.access_token, "jeton OAuth2");
    const expiresIn = Number(result.expires_in);
    if (!Number.isFinite(expiresIn) || expiresIn < 60 || expiresIn > 86_400) {
      throw new PispiError("Réponse PI-SPI invalide : durée du jeton.");
    }
    this.tokens.set(scope, { value, expiresAt: Date.now() + expiresIn * 1000 });
    return value;
  }

  async listAccounts(): Promise<PispiAccount[]> {
    const token = await this.accessToken("piz/compte.read");
    const response = await this.requestJson<AccountResponse>(SANDBOX_API_URL + "/comptes", {
      method: "GET",
      headers: {
        authorization: "Bearer " + token,
        "x-api-key": this.credentials.apiKey,
        accept: "application/json",
      },
    });
    if (!Array.isArray(response.data)) throw new PispiError("Réponse PI-SPI invalide : liste des comptes.");
    return response.data.map(parseAccount);
  }

  async getAccount(number: string): Promise<PispiAccountDetails> {
    if (!/^[A-Za-z0-9-]{4,64}$/.test(number)) throw new PispiError("Numéro de compte PI-SPI invalide.");
    const token = await this.accessToken("piz/compte.read");
    const response = await this.requestJson<AccountDetailsResponse>(
      SANDBOX_API_URL + "/comptes/" + encodeURIComponent(number),
      {
        method: "GET",
        headers: {
          authorization: "Bearer " + token,
          "x-api-key": this.credentials.apiKey,
          accept: "application/json",
        },
      },
    );
    const account = parseAccount(response);
    const balance = response.solde;
    if (balance !== undefined && typeof balance !== "string" && (typeof balance !== "number" || !Number.isSafeInteger(balance))) {
      throw new PispiError("Réponse PI-SPI invalide : solde.");
    }
    return {
      ...account,
      ...(balance !== undefined ? { balance: String(balance) } : {}),
      ...(typeof response.preConfirmation === "boolean" ? { preConfirmation: response.preConfirmation } : {}),
    };
  }


  async listPayments(options: {
    status?: "INITIE" | "ANNULE" | "ENVOYE" | "IRREVOCABLE" | "REJETE";
    page?: number;
    size?: number;
    sentDate?: string;
  } = {}): Promise<PispiPayment[]> {
    if (options.page !== undefined && (!Number.isInteger(options.page) || options.page < 1 || options.page > 10_000)) {
      throw new PispiError("Numéro de page PI-SPI invalide.");
    }
    if (options.size !== undefined && (!Number.isInteger(options.size) || options.size < 1 || options.size > 100)) {
      throw new PispiError("Taille de page PI-SPI invalide.");
    }
    if (options.sentDate !== undefined) {
      const date = new Date(options.sentDate + "T00:00:00Z");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(options.sentDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== options.sentDate) {
        throw new PispiError("Date de filtre PI-SPI invalide.");
      }
    }
    const query = new URLSearchParams();
    if (options.status) query.set("statut", options.status);
    if (options.sentDate) query.set("dateEnvoi", options.sentDate);
    if (options.page !== undefined) query.set("page", String(options.page));
    if (options.size !== undefined) query.set("size", String(options.size));
    const token = await this.accessToken("piz/paiement.read");
    const response = await this.requestJson<PaymentResponse>(
      SANDBOX_API_URL + "/paiements" + (query.size ? "?" + query.toString() : ""),
      {
        method: "GET",
        headers: {
          authorization: "Bearer " + token,
          "x-api-key": this.credentials.apiKey,
          accept: "application/json",
        },
      },
    );
    if (!Array.isArray(response.data)) throw new PispiError("Réponse PI-SPI invalide : liste des paiements.");
    return response.data.map(value => {
      if (!value || typeof value !== "object") throw new PispiError("Réponse PI-SPI invalide : paiement.");
      const row = value as Record<string, unknown>;
      const amount = row.montant;
      if (typeof amount !== "string" && (typeof amount !== "number" || !Number.isSafeInteger(amount))) throw new PispiError("Réponse PI-SPI invalide : montant du paiement.");
      return {
        transactionId: requiredString(row.txId, "identifiant de paiement"),
        status: requiredString(row.statut, "statut de paiement"),
        ...(typeof row.endToEndId === "string" ? { endToEndId: row.endToEndId } : {}),
        amountXof: String(amount),
        ...(typeof row.beneficiaireAlias === "string" ? { beneficiaryAlias: row.beneficiaireAlias } : {}),
        ...(typeof row.dateEnvoi === "string" ? { sentAt: row.dateEnvoi } : {}),
        ...(typeof row.motif === "string" ? { reason: row.motif } : {}),
      ...(typeof row.refDocNumero === "string" ? { documentNumber: row.refDocNumero } : {}),
      ...(typeof row.end2endId === "string" ? { endToEndId: row.end2endId } : {}),
      };
    });
  }


  async listAliases(accountNumber: string, options: { page?: number; size?: number } = {}): Promise<PispiAlias[]> {
    if (!/^[A-Za-z0-9-]{4,64}$/.test(accountNumber)) throw new PispiError("Numéro de compte PI-SPI invalide.");
    if (options.page !== undefined && (!Number.isInteger(options.page) || options.page < 1 || options.page > 10_000)) throw new PispiError("Numéro de page PI-SPI invalide.");
    if (options.size !== undefined && (!Number.isInteger(options.size) || options.size < 1 || options.size > 100)) throw new PispiError("Taille de page PI-SPI invalide.");
    const query = new URLSearchParams();
    if (options.page !== undefined) query.set("page", String(options.page));
    if (options.size !== undefined) query.set("size", String(options.size));
    const token = await this.accessToken("piz/alias.read");
    const response = await this.requestJson<AccountResponse>(
      SANDBOX_API_URL + "/comptes/" + encodeURIComponent(accountNumber) + "/alias" + (query.size ? "?" + query.toString() : ""),
      { method: "GET", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
    if (!Array.isArray(response.data)) throw new PispiError("Réponse PI-SPI invalide : liste des alias.");
    return response.data.map(value => {
      if (!value || typeof value !== "object") throw new PispiError("Réponse PI-SPI invalide : alias.");
      const row = value as Record<string, unknown>;
      return {
        key: requiredString(row.cle, "clé d'alias"),
        type: requiredString(row.type, "type d'alias"),
        account: requiredString(row.compte, "compte de l'alias"),
        ...(typeof row.dateCreation === "string" ? { createdAt: row.dateCreation } : {}),
      };
    });
  }

  async createAlias(accountNumber: string, type: "SHID" | "MCOD" = "SHID"): Promise<PispiAlias> {
    if (!/^[A-Za-z0-9-]{4,64}$/.test(accountNumber)) throw new PispiError("Numéro de compte PI-SPI invalide.");
    if (type !== "SHID" && type !== "MCOD") throw new PispiError("Type d'alias PI-SPI invalide.");
    const token = await this.accessToken("piz/alias.write");
    const response = await this.requestJson<Record<string, unknown>>(
      SANDBOX_API_URL + "/comptes/" + encodeURIComponent(accountNumber) + "/alias",
      {
        method: "POST",
        headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ type }),
      },
    );
    const row = response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : response;
    return {
      key: requiredString(row.cle, "clé d'alias"),
      type: requiredString(row.type, "type d'alias"),
      account: typeof row.compte === "string" ? row.compte : accountNumber,
      ...(typeof row.dateCreation === "string" ? { createdAt: row.dateCreation } : {}),
    };
  }

  async deleteAlias(accountNumber: string, aliasKey: string): Promise<void> {
    if (!/^[A-Za-z0-9-]{4,64}$/.test(accountNumber)) throw new PispiError("Numéro de compte PI-SPI invalide.");
    if (!/^[A-Za-z0-9+@._:-]{1,128}$/.test(aliasKey)) throw new PispiError("Clé d'alias PI-SPI invalide.");
    const token = await this.accessToken("piz/alias.delete");
    await this.requestJson<undefined>(
      SANDBOX_API_URL + "/comptes/" + encodeURIComponent(accountNumber) + "/alias/" + encodeURIComponent(aliasKey),
      { method: "DELETE", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
  }

  async lookupAlias(aliasKey: string): Promise<PispiAliasLookup> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(aliasKey)) {
      throw new PispiError("Alias PI-SPI invalide.");
    }
    const token = await this.accessToken("piz/enrolement_alias.read");
    const response = await this.requestJson<Record<string, unknown>>(
      SANDBOX_API_URL + "/alias/" + encodeURIComponent(aliasKey),
      { method: "GET", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
    const client = response.client && typeof response.client === "object" ? response.client as Record<string, unknown> : {};
    const alias = response.alias && typeof response.alias === "object" ? response.alias as Record<string, unknown> : {};
    return {
      key: requiredString(alias.cle, "clé d'alias"),
      clientName: requiredString(client.nom, "nom du titulaire"),
      country: requiredString(client.paysResidence, "pays du titulaire"),
      ...(typeof client.ville === "string" ? { city: client.ville } : {}),
      category: requiredString(client.categorie, "catégorie du titulaire"),
    };
  }

  async listPaymentRequests(options: { status?: string; page?: number; size?: number } = {}): Promise<PispiPaymentRequest[]> {
    if (options.page !== undefined && (!Number.isInteger(options.page) || options.page < 1 || options.page > 10_000)) throw new PispiError("Numéro de page PI-SPI invalide.");
    if (options.size !== undefined && (!Number.isInteger(options.size) || options.size < 1 || options.size > 100)) throw new PispiError("Taille de page PI-SPI invalide.");
    const query = new URLSearchParams();
    if (options.status) query.set("statut", options.status);
    if (options.page !== undefined) query.set("page", String(options.page));
    if (options.size !== undefined) query.set("size", String(options.size));
    const token = await this.accessToken("piz/demande_paiement.read");
    const response = await this.requestJson<AccountResponse>(
      SANDBOX_API_URL + "/demandes-paiements" + (query.size ? "?" + query.toString() : ""),
      { method: "GET", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
    if (!Array.isArray(response.data)) throw new PispiError("Réponse PI-SPI invalide : demandes de paiement.");
    return response.data.map(value => this.parsePaymentRequest(value));
  }

  async getPaymentRequest(transactionId: string): Promise<PispiPaymentRequest> {
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(transactionId)) throw new PispiError("Référence de demande PI-SPI invalide.");
    const token = await this.accessToken("piz/demande_paiement.read");
    const response = await this.requestJson<Record<string, unknown>>(
      SANDBOX_API_URL + "/demandes-paiements/" + encodeURIComponent(transactionId),
      { method: "GET", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
    const payload = response.data && typeof response.data === "object" ? response.data : response;
    const request = this.parsePaymentRequest(payload, transactionId);
    if (request.transactionId !== transactionId) throw new PispiError("La demande PI-SPI retournée ne correspond pas à la référence recherchée.");
    return request;
  }

  async verifyReceivedPayment(endToEndId: string): Promise<{ endToEndId: string; status: string }> {
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(endToEndId)) throw new PispiError("Identifiant de bout en bout PI-SPI invalide.");
    const token = await this.accessToken("piz/paiement.read");
    const response = await this.requestJson<Record<string, unknown>>(
      SANDBOX_API_URL + "/paiements/" + encodeURIComponent(endToEndId) + "/statuts",
      { method: "GET", headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, accept: "application/json" } },
    );
    const payload = response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : response;
    const status = requiredString(payload.statut ?? payload.status, "statut de paiement vérifié");
    if (!["INITIE", "ENVOYE", "IRREVOCABLE", "REJETE", "ANNULE"].includes(status)) {
      throw new PispiError("Réponse PI-SPI invalide : statut de paiement inconnu.");
    }
    return { endToEndId, status };
  }

  async createInvoicePaymentRequest(input: {
    transactionId: string;
    payerAlias: string;
    payeeAlias: string;
    amountXof: number;
    dueDate: string;
    reason: string;
    documentNumber: string;
  }): Promise<PispiPaymentRequest> {
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(input.transactionId)) throw new PispiError("Référence de demande PI-SPI invalide.");
    const aliasPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!aliasPattern.test(input.payerAlias) || !aliasPattern.test(input.payeeAlias)) {
      throw new PispiError("Les alias payeur et bénéficiaire doivent être des UUID PI-SPI valides.");
    }
    if (!Number.isSafeInteger(input.amountXof) || input.amountXof <= 0) throw new PispiError("Le montant de la demande doit être un entier positif sûr.");
    const due = new Date(input.dueDate + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate) || Number.isNaN(due.getTime()) || due.toISOString().slice(0, 10) !== input.dueDate) {
      throw new PispiError("Date limite de paiement PI-SPI invalide.");
    }
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    if (due <= today) throw new PispiError("La date limite de paiement doit être future.");
    if (input.reason.trim().length > 250 || !input.reason.trim() || input.documentNumber.trim().length > 100 || !input.documentNumber.trim()) {
      throw new PispiError("Motif ou référence de facture invalide.");
    }
    const token = await this.accessToken("piz/demande_paiement.write");
    const response = await this.requestJson<Record<string, unknown>>(SANDBOX_API_URL + "/demandes-paiements", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        txId: input.transactionId,
        confirmation: true,
        categorie: "401",
        payeurAlias: input.payerAlias,
        payeAlias: input.payeeAlias,
        montant: input.amountXof,
        dateLimitePaiement: input.dueDate,
        motif: input.reason.trim(),
        refDocType: "CINV",
        refDocNumero: input.documentNumber.trim(),
      }),
    });
    return this.parsePaymentRequest(response.data && typeof response.data === "object" ? response.data : response);
  }

  async confirmPaymentRequest(transactionId: string, decision: boolean): Promise<PispiPaymentRequest> {
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(transactionId)) throw new PispiError("Référence de demande PI-SPI invalide.");
    const token = await this.accessToken("piz/demande_paiement.write");
    const response = await this.requestJson<Record<string, unknown>>(
      SANDBOX_API_URL + "/demandes-paiements/" + encodeURIComponent(transactionId) + "/confirmations",
      {
        method: "PUT",
        headers: { authorization: "Bearer " + token, "x-api-key": this.credentials.apiKey, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ decision }),
      },
    );
    return this.parsePaymentRequest(response.data && typeof response.data === "object" ? response.data : response, transactionId);
  }

  private parsePaymentRequest(value: unknown, fallbackTransactionId?: string): PispiPaymentRequest {
    if (!value || typeof value !== "object") throw new PispiError("Réponse PI-SPI invalide : demande de paiement.");
    const row = value as Record<string, unknown>;
    const amount = row.montant;
    if (amount !== undefined && typeof amount !== "string" && (typeof amount !== "number" || !Number.isSafeInteger(amount))) {
      throw new PispiError("Réponse PI-SPI invalide : montant de la demande.");
    }
    return {
      transactionId: typeof row.txId === "string" ? row.txId : fallbackTransactionId ?? requiredString(row.txId, "identifiant de demande"),
      status: requiredString(row.statut, "statut de demande"),
      ...(typeof row.payeurAlias === "string" ? { payerAlias: row.payeurAlias } : {}),
      ...(typeof row.payeAlias === "string" ? { payeeAlias: row.payeAlias } : {}),
      ...(amount !== undefined ? { amountXof: String(amount) } : {}),
      ...(typeof row.payeurNom === "string" ? { payerName: row.payeurNom } : {}),
      ...(typeof row.payeurPays === "string" ? { payerCountry: row.payeurPays } : {}),
      ...(typeof row.dateLimitePaiement === "string" ? { dueDate: row.dateLimitePaiement } : {}),
      ...(typeof row.dateDemande === "string" ? { createdAt: row.dateDemande } : {}),
      ...(typeof row.motif === "string" ? { reason: row.motif } : {}),
      ...(typeof row.refDocNumero === "string" ? { documentNumber: row.refDocNumero } : {}),
      ...(typeof row.end2endId === "string" ? { endToEndId: row.end2endId } : {}),
      ...(typeof row.endToEndId === "string" ? { endToEndId: row.endToEndId } : {}),
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.tokens.clear();
    await this.dispatcher.close();
  }
}
