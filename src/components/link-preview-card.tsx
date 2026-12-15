"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { safeExternalHttpUrl } from "@/lib/safe-external-url";
import { selectPactoraPreviewVariant } from "@/lib/pactora-preview-variants";

type Preview = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
};

type RequestState =
  | { requestedUrl: string; status: "loading" }
  | { requestedUrl: string; status: "error" }
  | { requestedUrl: string; status: "ready"; preview: Preview };

export function LinkPreviewCard({ url, organizationId }: { url: string; organizationId: string }) {
  const [requestState, setRequestState] = useState<RequestState>({ requestedUrl: "", status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [imageFailed, setImageFailed] = useState(false);
  const safeRequestedUrl = safeExternalHttpUrl(url);
  const brandVariant = selectPactoraPreviewVariant(safeRequestedUrl ?? url);

  useEffect(() => {
    if (!safeRequestedUrl) return;

    const controller = new AbortController();
    setRequestState({ requestedUrl: safeRequestedUrl, status: "loading" });
    setImageFailed(false);

    const query = new URLSearchParams({
      organizationId,
      url: safeRequestedUrl,
    });

    fetch("/api/link-preview?" + query.toString(), {
      signal: controller.signal,
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async response => {
        if (!response.ok) throw new Error("Preview unavailable");
        return response.json() as Promise<Preview>;
      })
      .then(data => {
        if (!controller.signal.aborted) {
          setRequestState({ requestedUrl: safeRequestedUrl, status: "ready", preview: data });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setRequestState({ requestedUrl: safeRequestedUrl, status: "error" });
        }
      });

    return () => controller.abort();
  }, [safeRequestedUrl, organizationId, attempt]);

  if (!safeRequestedUrl) {
    return <span className="link-preview-fallback">{url}</span>;
  }

  const stateIsCurrent = requestState.requestedUrl === safeRequestedUrl;
  if (!stateIsCurrent || requestState.status === "loading") {
    return (
      <div className="link-preview-loading" aria-busy="true" aria-live="polite">
        <div className="link-preview-loading-banner" role="img" aria-label="Visuel de prévisualisation PACTORA">
          <Image src={brandVariant.src} alt="" fill sizes="(max-width: 520px) 100vw, 720px" priority unoptimized className="link-preview-brand-image" />
          <div className="link-preview-glass-status">
            <span className="link-preview-spinner" aria-hidden="true" />
            <span>Préparation de l’aperçu</span>
            <span className="link-preview-status-dot" aria-hidden="true" />
          </div>
        </div>
        <div className="link-preview-loading-copy" aria-hidden="true">
          <i className="link-preview-shimmer link-preview-shimmer-title" />
          <i className="link-preview-shimmer link-preview-shimmer-description" />
          <i className="link-preview-shimmer link-preview-shimmer-domain" />
        </div>
      </div>
    );
  }

  if (requestState.status === "error") {
    return (
      <div className="link-preview-error">
        <div className="link-preview-error-banner" role="img" aria-label="Visuel de prévisualisation PACTORA">
          <Image src={brandVariant.src} alt="" fill sizes="(max-width: 520px) 100vw, 720px" unoptimized className="link-preview-brand-image" />
          <span className="link-preview-glass-status">
            <span className="link-preview-status-dot" aria-hidden="true" />
            <span>Prévisualisation momentanément indisponible</span>
          </span>
        </div>
        <div className="link-preview-error-copy">
          <strong>Aperçu indisponible</strong>
          <span>Le lien reste accessible. Vous pouvez réessayer dans un instant.</span>
          <a href={safeRequestedUrl} target="_blank" rel="noopener noreferrer">
            Ouvrir le lien <span aria-hidden="true">↗</span>
          </a>
        </div>
        <button type="button" onClick={() => setAttempt(value => value + 1)}>
          Réessayer
        </button>
      </div>
    );
  }

  const preview = requestState.preview;
  const finalHref = safeExternalHttpUrl(preview.finalUrl) ?? safeRequestedUrl;
  const safeImageUrl = preview.imageUrl ? safeExternalHttpUrl(preview.imageUrl) : null;
  const imageQuery = safeImageUrl
    ? new URLSearchParams({ organizationId, url: safeImageUrl }).toString()
    : null;
  const imageSrc = imageQuery ? "/api/link-preview/image?" + imageQuery : null;

  return (
    <a className="link-preview-card" href={finalHref} target="_blank" rel="noopener noreferrer">
      <span className="link-preview-media">
        {imageSrc && !imageFailed ? (
          <Image
            className="link-preview-image"
            src={imageSrc}
            alt={"Aperçu de " + preview.siteName}
            fill
            sizes="(max-width: 520px) 100vw, 720px"
            unoptimized
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span className="link-preview-brand-fallback" role="img" aria-label="Visuel de prévisualisation PACTORA">
            <Image src={brandVariant.src} alt="" fill sizes="(max-width: 520px) 100vw, 720px" unoptimized className="link-preview-brand-image" />
          </span>
        )}
      </span>
      <span className="link-preview-content">
        <span className="link-preview-copy">
          <strong>{preview.title}</strong>
          {preview.description ? <span>{preview.description}</span> : null}
          <small>{preview.siteName}</small>
        </span>
        <span className="link-preview-open" aria-hidden="true">↗</span>
      </span>
    </a>
  );
}
