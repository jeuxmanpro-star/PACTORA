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
  amountMinor: string;
  beneficiaryAlias?: string;
  sentAt?: string;
  reason?: string;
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
  private token: { value: string; expiresAt: number } | null = null;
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

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const body = new URLSearchParams({
      grant_type: "client_credentials",
      client_id: this.credentials.clientId,
      client_secret: this.credentials.clientSecret,
      scope: "piz/compte.read piz/paiement.read",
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
    this.token = { value, expiresAt: Date.now() + expiresIn * 1000 };
    return value;
  }

  async listAccounts(): Promise<PispiAccount[]> {
    const token = await this.accessToken();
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
    const token = await this.accessToken();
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
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(options.sentDate) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== options.sentDate) {
        throw new PispiError("Date de filtre PI-SPI invalide.");
      }
    }
    const query = new URLSearchParams();
    if (options.status) query.set("statut", options.status);
    if (options.sentDate) query.set("dateEnvoi", options.sentDate);
    if (options.page !== undefined) query.set("page", String(options.page));
    if (options.size !== undefined) query.set("size", String(options.size));
    const token = await this.accessToken();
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
        amountMinor: String(amount),
        ...(typeof row.beneficiaireAlias === "string" ? { beneficiaryAlias: row.beneficiaireAlias } : {}),
        ...(typeof row.dateEnvoi === "string" ? { sentAt: row.dateEnvoi } : {}),
        ...(typeof row.motif === "string" ? { reason: row.motif } : {}),
      };
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.token = null;
    await this.dispatcher.close();
  }
}
