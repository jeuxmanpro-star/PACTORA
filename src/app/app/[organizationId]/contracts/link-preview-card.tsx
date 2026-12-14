"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

type Preview = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
};

function safeExternalHref(value: string) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function waitForRetry(milliseconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, milliseconds);
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });
}

function PactoraOrbitMark() {
  return (
    <span className="link-preview-orbit-mark" aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        <path d="M12 10h17c8 0 13 4 13 11S37 32 29 32H21v8H12V23h17c2 0 4-1 4-3s-2-3-4-3H12V10Z" fill="currentColor" />
        <path d="M5 31c5-10 17-17 29-17 7 0 10 4 8 9-3 9-16 16-28 17-5 0-8-1-9-4" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="m38 3 2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="currentColor" />
      </svg>
    </span>
  );
}

export function LinkPreviewCard({ url, organizationId }: { url: string; organizationId: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPreview() {
      setLoading(true);
      setPreview(null);
      setError(null);
      setImageFailed(false);

      try {
        const endpoint = "/api/link-preview?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(url);

        for (let attempt = 0; attempt < 3; attempt += 1) {
          const response = await fetch(endpoint, {
            signal: controller.signal,
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
          });

          if (response.status === 409 && attempt < 2) {
            const retryAfter = Number(response.headers.get("Retry-After") ?? "2");
            await waitForRetry(Math.max(1, Math.min(retryAfter, 4)) * 1000, controller.signal);
            continue;
          }

          if (!response.ok) {
            const body = await response.json().catch(() => null) as { error?: string } | null;
            throw new Error(body?.error || "L'aperçu n'est pas disponible pour le moment.");
          }

          const data = await response.json() as Preview;
          if (!data.title || !safeExternalHref(data.finalUrl)) {
            throw new Error("Les informations reçues ne permettent pas d'afficher cet aperçu.");
          }
          if (!controller.signal.aborted) setPreview(data);
          return;
        }

        throw new Error("La prévisualisation prend plus de temps que prévu. Réessayez dans un instant.");
      } catch (caught) {
        if (!controller.signal.aborted) {
          setError(caught instanceof Error ? caught.message : "Impossible de charger cet aperçu.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void loadPreview();
    return () => controller.abort();
  }, [url, organizationId, retryKey]);

  const fallbackHref = safeExternalHref(url);

  if (loading) {
    return (
      <section className="link-preview-loading" aria-busy="true" aria-live="polite" aria-label="Chargement de l'aperçu du lien">
        <div className="link-preview-loading-hero">
          <div className="link-preview-loading-brand">
            <PactoraOrbitMark />
            <span><strong>PACTORA</strong><small>ONE PLATFORM. EVERY OPERATION.</small></span>
          </div>
          <span className="link-preview-loading-ring" aria-hidden="true" />
          <span className="link-preview-loading-sweep" aria-hidden="true" />
        </div>
        <div className="link-preview-loading-copy">
          <span className="link-preview-loading-status">Préparation de l&apos;aperçu</span>
          <i className="is-title" /><i /><i className="is-short" />
        </div>
      </section>
    );
  }

  if (!preview) {
    return (
      <section className="link-preview-unavailable" aria-live="polite">
        <div className="link-preview-unavailable-mark"><PactoraOrbitMark /></div>
        <div className="link-preview-unavailable-copy">
          <strong>Aperçu indisponible</strong>
          <span>{error || "Le site ne fournit pas de prévisualisation exploitable."}</span>
          {fallbackHref ? <a href={fallbackHref} target="_blank" rel="noopener noreferrer">{new URL(fallbackHref).hostname.replace(/^www\./, "")} <span aria-hidden="true">↗</span></a> : <small>Adresse externe non reconnue</small>}
        </div>
        <button className="link-preview-retry" type="button" onClick={() => setRetryKey(value => value + 1)}>Réessayer</button>
      </section>
    );
  }

  const imageSrc = preview.imageUrl && !imageFailed
    ? "/api/link-preview/image?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(preview.imageUrl)
    : null;
  const publisher = preview.siteName || new URL(preview.finalUrl).hostname.replace(/^www\./, "");

  return (
    <article className="link-preview-result">
      <a className="link-preview-result-link" href={preview.finalUrl} target="_blank" rel="noopener noreferrer" aria-label={"Ouvrir " + preview.title + " dans un nouvel onglet"}>
        <div className={"link-preview-result-media" + (imageSrc ? "" : " is-empty")}>
          {imageSrc ? (
            <Image
              className="link-preview-image"
              src={imageSrc}
              alt={"Bannière de " + publisher}
              width={1200}
              height={630}
              sizes="(max-width: 600px) 100vw, 720px"
              unoptimized
              onError={() => setImageFailed(true)}
            />
          ) : (
            <div className="link-preview-result-brand-fallback"><PactoraOrbitMark /><span>{publisher}</span></div>
          )}
          <span className="link-preview-result-domain">{publisher}</span>
        </div>
        <span className="link-preview-result-copy">
          <strong>{preview.title}</strong>
          {preview.description ? <span>{preview.description}</span> : null}
          <small><span className="link-preview-link-icon" aria-hidden="true">↗</span> Ouvrir la page</small>
        </span>
      </a>
    </article>
  );
}
