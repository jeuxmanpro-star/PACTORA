"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { listDocumentContactsAction, type DocumentContactOption } from "./actions";

type Props = {
  organizationId: string;
  userId: string;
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
  const [contacts, setContacts] = useState<DocumentContactOption[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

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

  useEffect(() => {
    if (!shouldLoad || contacts !== null) return;
    let active = true;

    listDocumentContactsAction(props.organizationId)
      .then((result) => {
        if (!active) return;
        if ("error" in result) {
          setLoadError(result.error);
          return;
        }
        setContacts(result.contacts);
        setLoadError(null);
      })
      .catch(() => {
        if (active) setLoadError("La liste des contacts n'a pas pu être chargée. Réessayez.");
      });

    return () => { active = false; };
  }, [shouldLoad, contacts, props.organizationId, attempt]);

  return (
    <div ref={containerRef}>
      {!shouldLoad ? (
        <div className="workspace-composer-deferred" aria-busy="true" aria-live="polite">
          <span className="pm-skeleton" aria-hidden="true" />
          <span>L’éditeur et ses contacts seront chargés à l’approche de cette section.</span>
        </div>
      ) : loadError ? (
        <div className="workspace-composer-deferred" role="alert">
          <span>{loadError}</span>
          <button type="button" onClick={() => { setLoadError(null); setAttempt((value) => value + 1); }}>
            Réessayer
          </button>
        </div>
      ) : contacts === null ? (
        <div className="workspace-composer-deferred" aria-busy="true" role="status">
          <span className="pm-skeleton" aria-hidden="true" />
          <span>Chargement des contacts de votre organisation…</span>
        </div>
      ) : (
        <SalesDocumentComposer {...props} contacts={contacts} />
      )}
    </div>
  );
}
