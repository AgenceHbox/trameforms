"use client";

import { useState, useTransition } from "react";
import { retryDelivery } from "../../../../actions";

export default function RetryDelivery({
  workspaceSlug,
  deliveryId,
  formId,
  submissionId,
}: {
  workspaceSlug?: string;
  deliveryId: string;
  formId: string;
  submissionId: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <button
        type="button"
        className="tf-btn tf-btn-secondary"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await retryDelivery(workspaceSlug, deliveryId, formId, submissionId);
            setError(result.ok ? null : result.error);
          })
        }
      >
        {pending ? "…" : "Rejouer"}
      </button>
      {error && (
        <span className="tf-muted" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
