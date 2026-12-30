"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { restoreDocumentVersionAction } from "../actions";

export function RestoreDocxVersionButton({
  organizationId,
  documentId,
  sourceVersionId,
  latestVersionId,
  sourceVersionNumber,
}: {
  organizationId: string;
  documentId: string;
  sourceVersionId: string;
  latestVersionId: string;
  sourceVersionNumber: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  function restore() {
    if (!window.confirm(`Restaurer la version ${sourceVersionNumber} comme une nouvelle version ? L’historique actuel sera conservé.`)) return;
    const formData = new FormData();
    formData.set("organizationId", organizationId);
    formData.set("documentId", documentId);
    formData.set("sourceVersionId", sourceVersionId);
    formData.set("expectedLatestVersionId", latestVersionId);
    setMessage("");
    startTransition(async () => {
      const result = await restoreDocumentVersionAction(formData);
      setError(Boolean(result.error));
      setMessage(result.error ?? result.success ?? "");
      if (result.success) router.refresh();
    });
  }

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button className="file-open" type="button" onClick={restore} disabled={pending}>
        {pending ? "Restauration…" : "Restaurer comme nouvelle version"}
      </button>
      {message && <span role="status" aria-live="polite" className={error ? "text-sm text-red-700" : "text-sm text-green-700"}>{message}</span>}
    </span>
  );
}
