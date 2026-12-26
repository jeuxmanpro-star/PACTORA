import type { OfflineDraftScope } from "./drafts";

const KEYRING_DATABASE = "pactora-offline-keyring";
const KEYRING_STORE = "keys";
const KEY_VERSION = "v1";

function keyId(scope: OfflineDraftScope): string {
  return `drafts:${scope.userId}:${scope.organizationId}:${KEY_VERSION}`;
}

function openKeyring(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(KEYRING_DATABASE, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(KEYRING_STORE)) database.createObjectStore(KEYRING_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Le trousseau de chiffrement local est indisponible."));
    request.onblocked = () => reject(new Error("Fermez les autres onglets PACTORA pour initialiser le coffre chiffré."));
  });
}

async function readKey(scope: OfflineDraftScope): Promise<CryptoKey | undefined> {
  const database = await openKeyring();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(KEYRING_STORE, "readonly");
      const request = transaction.objectStore(KEYRING_STORE).get(keyId(scope));
      request.onsuccess = () => resolve(request.result as CryptoKey | undefined);
      request.onerror = () => reject(request.error ?? new Error("Lecture de la clé locale impossible."));
    });
  } finally {
    database.close();
  }
}

async function storeKeyIfAbsent(scope: OfflineDraftScope, key: CryptoKey): Promise<void> {
  const database = await openKeyring();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(KEYRING_STORE, "readwrite");
      transaction.objectStore(KEYRING_STORE).add(key, keyId(scope));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Enregistrement de la clé locale impossible."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Initialisation de la clé locale annulée."));
    });
  } finally {
    database.close();
  }
}

export async function getOfflineDraftEncryptionKey(scope: OfflineDraftScope): Promise<CryptoKey> {
  if (typeof window === "undefined" || !globalThis.crypto?.subtle || typeof indexedDB === "undefined") {
    throw new Error("Ce navigateur ne prend pas en charge le chiffrement sécurisé des brouillons.");
  }
  const existing = await readKey(scope);
  if (existing) return existing;

  const generated = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  try {
    await storeKeyIfAbsent(scope, generated);
    return generated;
  } catch (error) {
    // Another tab may have created the same scoped key at the same time.
    const winner = await readKey(scope);
    if (winner) return winner;
    throw error;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export async function encryptOfflineDraftText(plaintext: string, key: CryptoKey): Promise<string> {
  const iv = new ArrayBuffer(12);
  crypto.getRandomValues(new Uint8Array(iv));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `pactora:enc:v1:${toBase64(new Uint8Array(iv))}:${toBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptOfflineDraftText(encoded: string, key: CryptoKey): Promise<string> {
  const parts = encoded.split(":");
  if (parts.length !== 5 || parts[0] !== "pactora" || parts[1] !== "enc" || parts[2] !== "v1") {
    throw new Error("Format de brouillon chiffré non reconnu.");
  }
  const decodedIv = fromBase64(parts[3]);
  const iv = new ArrayBuffer(decodedIv.byteLength);
  new Uint8Array(iv).set(decodedIv);
  const decodedCiphertext = fromBase64(parts[4]);
  const ciphertext = new ArrayBuffer(decodedCiphertext.byteLength);
  new Uint8Array(ciphertext).set(decodedCiphertext);
  const plaintext = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    ciphertext,
  );
  return new TextDecoder().decode(plaintext);
}
