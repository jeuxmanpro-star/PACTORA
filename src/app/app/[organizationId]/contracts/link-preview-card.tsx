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

export function LinkPreviewCard({ url, organizationId }: { url: string; organizationId: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPreview(null);
    setImageFailed(false);
    fetch("/api/link-preview?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(url), {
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
  }, [url]);

  if (loading) {
    return <div className="link-preview-skeleton" aria-busy="true"><span /><div><i /><i /><i /></div></div>;
  }

  if (!preview) {
    return <a className="link-preview-fallback" href={url} target="_blank" rel="noopener noreferrer">{url} ↗</a>;
  }

  const imageSrc = preview.imageUrl
    ? "/api/link-preview/image?organizationId=" + encodeURIComponent(organizationId) + "&url=" + encodeURIComponent(preview.imageUrl)
    : null;

  return <a className="link-preview-card" href={preview.finalUrl} target="_blank" rel="noopener noreferrer">
    {imageSrc && !imageFailed ? <Image
      className="link-preview-image"
      src={imageSrc}
      alt={"Aperçu de " + preview.siteName}
      width={144}
      height={104}
      unoptimized
      onError={() => setImageFailed(true)}
    /> : null}
    <span className="link-preview-copy">
      <strong>{preview.title}</strong>
      {preview.description ? <span>{preview.description}</span> : null}
      <small>{preview.siteName}</small>
    </span>
    <span className="link-preview-open" aria-hidden="true">↗</span>
  </a>;
}
