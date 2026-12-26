import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

type WorkerEvent = {
  request?: { method: string; mode: string; url: string };
  respondWith?: (response: Promise<unknown>) => void;
  waitUntil?: (promise: Promise<unknown>) => void;
};

const workerSource = readFileSync(
  fileURLToPath(new URL("../public/sw.js", import.meta.url)),
  "utf8",
);

function createWorker(fetchImpl = vi.fn()) {
  const listeners = new Map<string, (event: WorkerEvent) => void>();
  const cache = {
    add: vi.fn(async () => undefined),
    put: vi.fn(async () => undefined),
  };
  const cacheStorage = {
    open: vi.fn(async () => cache),
    match: vi.fn(async () => undefined as unknown),
    keys: vi.fn(async () => ["pactora-static-shell-old", "unrelated-cache"]),
    delete: vi.fn(async () => true),
  };
  const self = {
    location: { origin: "https://pactora.test" },
    addEventListener: vi.fn((type: string, callback: (event: WorkerEvent) => void) => listeners.set(type, callback)),
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined) },
  };

  runInNewContext(workerSource, {
    self,
    caches: cacheStorage,
    fetch: fetchImpl,
    URL,
    Promise,
    Response: { error: () => "network-error" },
  });

  return { listeners, cache, cacheStorage, self };
}

function fetchEvent(url: string, options: { method?: string; mode?: string } = {}) {
  return {
    request: {
      method: options.method ?? "GET",
      mode: options.mode ?? "cors",
      url,
    },
    respondWith: vi.fn() as (response: Promise<unknown>) => void,
  };
}

describe("PACTORA service worker privacy boundary", () => {
  it.each(["/api/private", "/auth/callback", "/sign/private-token", "/f/public-form", "/app/org-1"])(
    "does not intercept private or sensitive route %s",
    (path) => {
      const worker = createWorker();
      const event = fetchEvent(`https://pactora.test${path}`);
      worker.listeners.get("fetch")?.(event);
      expect(event.respondWith).not.toHaveBeenCalled();
    },
  );

  it("does not intercept cross-origin requests or non-GET mutations", () => {
    const worker = createWorker();
    const external = fetchEvent("https://cdn.example.test/library.js");
    const mutation = fetchEvent("https://pactora.test/api/private", { method: "POST" });
    worker.listeners.get("fetch")?.(external);
    worker.listeners.get("fetch")?.(mutation);
    expect(external.respondWith).not.toHaveBeenCalled();
    expect(mutation.respondWith).not.toHaveBeenCalled();
  });

  it("serves the offline shell only after a navigation network failure", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline"); });
    const worker = createWorker(fetchImpl);
    worker.cacheStorage.match.mockResolvedValue("offline-shell");
    const event = fetchEvent("https://pactora.test/documents", { mode: "navigate" });
    worker.listeners.get("fetch")?.(event);
    expect(event.respondWith).toHaveBeenCalledOnce();
    await expect(event.respondWith.mock.calls[0][0]).resolves.toBe("offline-shell");
    expect(worker.cacheStorage.match).toHaveBeenCalledWith("/offline.html");
  });

  it("uses cache-first only for same-origin Next.js static assets", async () => {
    const worker = createWorker();
    worker.cacheStorage.match.mockResolvedValue("cached-static-asset");
    const event = fetchEvent("https://pactora.test/_next/static/chunks/app.js");
    worker.listeners.get("fetch")?.(event);
    await expect(event.respondWith.mock.calls[0][0]).resolves.toBe("cached-static-asset");
    expect(worker.cacheStorage.match).toHaveBeenCalledWith(event.request);
  });

  it("installs the offline fallback and removes only obsolete PACTORA shell caches", async () => {
    const worker = createWorker();
    const installEvent = { waitUntil: vi.fn() as (promise: Promise<unknown>) => void };
    worker.listeners.get("install")?.(installEvent);
    await installEvent.waitUntil.mock.calls[0][0];
    expect(worker.cache.add).toHaveBeenCalledWith("/offline.html");
    expect(worker.self.skipWaiting).toHaveBeenCalledOnce();

    const activateEvent = { waitUntil: vi.fn() as (promise: Promise<unknown>) => void };
    worker.listeners.get("activate")?.(activateEvent);
    await activateEvent.waitUntil.mock.calls[0][0];
    expect(worker.cacheStorage.delete).toHaveBeenCalledTimes(1);
    expect(worker.cacheStorage.delete).toHaveBeenCalledWith("pactora-static-shell-old");
    expect(worker.self.clients.claim).toHaveBeenCalledOnce();
  });
});
