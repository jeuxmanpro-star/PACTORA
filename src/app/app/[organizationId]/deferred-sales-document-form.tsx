"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

type ContactOption = { id: string; display_name: string; kind: string };
type Props = {
  organizationId: string;
  userId: string;
  contacts: ContactOption[];
  currencyCode: string;
  today: string;
};

const SalesDocumentComposer = dynamic(
  () => import("./create-document-form").then((module) => module.CreateSalesDocumentForm),
  {
    ssr: false,
    loading: () => (
      <div className="workspace-composer-deferred" aria-busy="true" role="status">
        <span className="pm-skeleton" aria-hidden="true" />
        <span>Préparation de l’éditeur de documents…</span>
      </div>
    ),
  },
);

export function DeferredSalesDocumentForm(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: "480px 0px" },
    );

    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={containerRef}>
      {shouldLoad ? (
        <SalesDocumentComposer {...props} />
      ) : (
        <div className="workspace-composer-deferred" aria-busy="true" aria-live="polite">
          <span className="pm-skeleton" aria-hidden="true" />
          <span>L’éditeur sera chargé à l’approche de cette section.</span>
        </div>
      )}
    </div>
  );
}
