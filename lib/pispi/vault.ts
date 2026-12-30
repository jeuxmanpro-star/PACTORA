import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PispiSandboxCredentials } from "./client";

const CIPHER = "aes-256-gcm";
const KEY_ENV = "PI_SPI_CREDENTIALS_ENCRYPTION_KEY";
const VERSION = 1;

export type EncryptedPispiCredentials = {
  credentials_ciphertext: string;
  encryption_iv: string;
  encryption_tag: string;
  encryption_version: number;
};

function encryptionKey(): Buffer {
  const encoded = process.env[KEY_ENV];
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
    throw new Error("PI-SPI credential encryption is not configured.");
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error("PI-SPI credential encryption is not configured.");
  }
  return key;
}

function associatedData(organizationId: string): Buffer {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(organizationId)) {
    throw new Error("Invalid organization identifier.");
  }
  return Buffer.from(`pactora:pi-spi:v${VERSION}:${organizationId.toLowerCase()}`, "utf8");
}

export function validatePispiCredentials(value: unknown): PispiSandboxCredentials {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("PI-SPI credentials are invalid.");
  }
  const input = value as Record<string, unknown>;
  const fields = ["clientId", "clientSecret", "apiKey", "certificatePem", "privateKeyPem"] as const;
  const credentials = {} as PispiSandboxCredentials;
  for (const field of fields) {
    const entry = input[field];
    if (typeof entry !== "string" || !entry.trim() || entry.length > 24_000) {
      throw new Error("PI-SPI credentials are incomplete.");
    }
    credentials[field] = entry.trim();
  }
  if (!credentials.certificatePem.includes("-----BEGIN CERTIFICATE-----")
    || !/-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(credentials.privateKeyPem)) {
    throw new Error("Le certificat ou la clé privée PI-SPI est invalide.");
  }
  return credentials;
}

export function encryptPispiCredentials(
  organizationId: string,
  input: unknown,
): EncryptedPispiCredentials {
  const credentials = validatePispiCredentials(input);
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER, encryptionKey(), iv);
  cipher.setAAD(associatedData(organizationId));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(credentials), "utf8"),
    cipher.final(),
  ]);
  return {
    credentials_ciphertext: ciphertext.toString("base64"),
    encryption_iv: iv.toString("base64"),
    encryption_tag: cipher.getAuthTag().toString("base64"),
    encryption_version: VERSION,
  };
}

export function decryptPispiCredentials(
  organizationId: string,
  encrypted: EncryptedPispiCredentials,
): PispiSandboxCredentials {
  if (encrypted.encryption_version !== VERSION) {
    throw new Error("Unsupported PI-SPI credential encryption version.");
  }
  try {
    const decipher = createDecipheriv(
      CIPHER,
      encryptionKey(),
      Buffer.from(encrypted.encryption_iv, "base64"),
    );
    decipher.setAAD(associatedData(organizationId));
    decipher.setAuthTag(Buffer.from(encrypted.encryption_tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(encrypted.credentials_ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
    return validatePispiCredentials(JSON.parse(plaintext));
  } catch {
    throw new Error("Impossible de déchiffrer les identifiants PI-SPI.");
  }
}
