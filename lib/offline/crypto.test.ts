import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { decryptOfflineDraftText, encryptOfflineDraftText } from "./crypto";

const plaintext = JSON.stringify({
  documentType: "invoice",
  notes: "Brouillon confidentiel — Ouagadougou",
  totalMinor: "125000",
});

let key: CryptoKey;
let otherKey: CryptoKey;

beforeAll(async () => {
  vi.stubGlobal("crypto", webcrypto);
  key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  otherKey = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
});

describe("offline draft encryption envelope", () => {
  it("round-trips UTF-8 JSON without exposing plaintext in the stored envelope", async () => {
    const encoded = await encryptOfflineDraftText(plaintext, key);
    expect(encoded.startsWith("pactora:enc:v1:")).toBe(true);
    expect(encoded).not.toContain("Ouagadougou");
    expect(await decryptOfflineDraftText(encoded, key)).toBe(plaintext);
  });

  it("uses a fresh initialization vector for each encryption", async () => {
    const first = await encryptOfflineDraftText(plaintext, key);
    const second = await encryptOfflineDraftText(plaintext, key);
    expect(first.split(":")[3]).not.toBe(second.split(":")[3]);
    expect(first).not.toBe(second);
  });

  it("rejects ciphertext modified after encryption", async () => {
    const encoded = await encryptOfflineDraftText(plaintext, key);
    const parts = encoded.split(":");
    const ciphertext = parts[4];
    parts[4] = `${ciphertext[0] === "A" ? "B" : "A"}${ciphertext.slice(1)}`;
    await expect(decryptOfflineDraftText(parts.join(":"), key)).rejects.toThrow();
  });

  it("rejects a ciphertext encrypted with a different scoped key", async () => {
    const encoded = await encryptOfflineDraftText(plaintext, key);
    await expect(decryptOfflineDraftText(encoded, otherKey)).rejects.toThrow();
  });

  it("rejects unknown envelope versions before attempting decryption", async () => {
    await expect(decryptOfflineDraftText("pactora:enc:v9:AA==:AA==", key)).rejects.toThrow("Format de brouillon chiffré non reconnu.");
  });
});
