"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { safeExternalHttpUrl } from "@/lib/safe-external-url";

type Preview = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
};

export function LinkPreviewCard({ url, organizationId }: { url: string; organizationId: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageFailed, setImageFailed] = useState(false);
  const safeRequestedUrl = safeExternalHttpUrl(url);

  useEffect(() => {
    const controller = new AbortController();
    setPreview(null);
    setImageFailed(false);
    if (!safeRequestedUrl) {
      setLoading(false);
      return () => controller.abort();
    }

    setLoading(true);
    fetch("/api/link-preview?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(safeRequestedUrl), {
      signal: controller.signal,
      credentials: "same-origin",
      cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error("Preview unavailable");
      return response.json() as Promise<Preview>;
    }).then(data => {
      if (!controller.signal.aborted) setPreview(data);
    }).catch(() => {
      if (!controller.signal.aborted) setPreview(null);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [safeRequestedUrl, organizationId]);

  if (loading) {
    return <div className="link-preview-skeleton" aria-busy="true"><span /><div><i /><i /><i /></div></div>;
  }

  if (!preview || !safeRequestedUrl) {
    return safeRequestedUrl
      ? <a className="link-preview-fallback" href={safeRequestedUrl} target="_blank" rel="noopener noreferrer">{safeRequestedUrl} ↗</a>
      : <span className="link-preview-fallback">{url}</span>;
  }

  const finalHref = safeExternalHttpUrl(preview.finalUrl) ?? safeRequestedUrl;
  const safeImageUrl = preview.imageUrl ? safeExternalHttpUrl(preview.imageUrl) : null;
  const imageSrc = safeImageUrl
    ? "/api/link-preview/image?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(safeImageUrl)
    : null;
  const monogram = (preview.siteName.trim().slice(0, 1) || "↗").toLocaleUpperCase("fr-FR");

  return <a className="link-preview-card" href={finalHref} target="_blank" rel="noopener noreferrer">
    {imageSrc && !imageFailed
      ? <Image className="link-preview-image" src={imageSrc} alt={"Aperçu de " + preview.siteName} width={144} height={104} unoptimized onError={() => setImageFailed(true)} />
      : <span className="link-preview-monogram" aria-hidden="true">{monogram}</span>}
    <span className="link-preview-copy">
      <strong>{preview.title}</strong>
      {preview.description ? <span>{preview.description}</span> : null}
      <small>{preview.siteName}</small>
    </span>
    <span className="link-preview-open" aria-hidden="true">↗</span>
  </a>;
}
