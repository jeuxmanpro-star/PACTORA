import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { decryptPispiCredentials, encryptPispiCredentials } from "./vault";

const originalKey = process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY;
const organizationId = "4a3c5b8a-34f1-4c7d-8a9b-1c2d3e4f5a6b";
const credentials = {
  clientId: "sandbox-client",
  clientSecret: "secret-that-must-not-be-stored-in-plaintext",
  apiKey: "sandbox-api-key",
  certificatePem: "-----BEGIN CERTIFICATE-----\nfake\n-----END CERTIFICATE-----",
  privateKeyPem: "-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----",
};

function configureKey() {
  process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
}

afterEach(() => {
  if (originalKey === undefined) delete process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY;
  else process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY = originalKey;
});

describe("PI-SPI credential vault", () => {
  it("encrypts credentials and decrypts them only for the bound organization", () => {
    configureKey();
    const encrypted = encryptPispiCredentials(organizationId, credentials);
    expect(encrypted.credentials_ciphertext).not.toContain(credentials.clientSecret);
    expect(encrypted).toMatchObject({ encryption_version: 1 });
    expect(decryptPispiCredentials(organizationId, encrypted)).toEqual(credentials);
    expect(() => decryptPispiCredentials("5b3c5b8a-34f1-4c7d-8a9b-1c2d3e4f5a6b", encrypted))
      .toThrow("Impossible de déchiffrer les identifiants PI-SPI.");
  });

  it("rejects a missing or malformed encryption key", () => {
    delete process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY;
    expect(() => encryptPispiCredentials(organizationId, credentials))
      .toThrow("PI-SPI credential encryption is not configured.");
    process.env.PI_SPI_CREDENTIALS_ENCRYPTION_KEY = "not-a-key";
    expect(() => encryptPispiCredentials(organizationId, credentials))
      .toThrow("PI-SPI credential encryption is not configured.");
  });

  it("rejects incomplete credentials and malformed PEM material", () => {
    configureKey();
    expect(() => encryptPispiCredentials(organizationId, { ...credentials, apiKey: "" }))
      .toThrow("PI-SPI credentials are incomplete.");
    expect(() => encryptPispiCredentials(organizationId, { ...credentials, privateKeyPem: "no key" }))
      .toThrow("Le certificat ou la clé privée PI-SPI est invalide.");
  });

  it("rejects ciphertext modified after storage", () => {
    configureKey();
    const encrypted = encryptPispiCredentials(organizationId, credentials);
    const modified = { ...encrypted, credentials_ciphertext: Buffer.from("tampered").toString("base64") };
    expect(() => decryptPispiCredentials(organizationId, modified))
      .toThrow("Impossible de déchiffrer les identifiants PI-SPI.");
  });
});
