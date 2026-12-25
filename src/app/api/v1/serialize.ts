// Formes publiques des réponses `/api/v1` (ADR 0001 §7). Jamais d'identifiant interne (`workspaceId`,
// `formId`, `formVersionId`, `idempotencyKey`…), de `ipHash`/`userAgent`, de secret chiffré, de cible
// de livraison ni de jeton : seuls les champs publics des formulaires et des soumissions. Les pièces
// jointes sont des URLs (même forme que la page publique), construites depuis les lignes `Attachment`.

import type { Prisma } from "@/generated/prisma/client";
import { connectorIdOf } from "@/lib/connectors/types";
import { attachmentUrl, formRef, submissionRef } from "@/lib/uploads";

export type PublicFormListItem = { slug: string; title: string; updatedAt: string };
export type PublicFormDetail = { slug: string; title: string; version: number; schema: unknown; updatedAt: string };

export type PublicAttachment = { url: string; fileName: string; mimeType: string; sizeBytes: number };
export type PublicSubmission = { id: string; createdAt: string; data: unknown; attachments: PublicAttachment[] };

type FormRef = { slug: string; legacyFormId: string | null };
type SubmissionRef = { id: string; externalId: string | null };
type AttachmentRow = { storageKey: string; fileName: string; mimeType: string; sizeBytes: number };

export function publicFormListItem(form: { slug: string; title: string; updatedAt: Date }): PublicFormListItem {
  return { slug: form.slug, title: form.title, updatedAt: form.updatedAt.toISOString() };
}

// Formulaire vu par une clé de gestion : son état en plus, et le chemin de sa page tant qu'elle est en
// ligne (chemin seul : l'hôte est celui que l'appelant utilise déjà, il désigne l'espace en saas).
export function managedForm(form: { slug: string; title: string; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; updatedAt: Date }) {
  return {
    ...publicFormListItem(form),
    status: form.status.toLowerCase(),
    publicPath: form.status === "PUBLISHED" ? `/f/${form.slug}` : null,
  };
}

// Transmission : canal, jamais l'adresse visée ni le texte de l'erreur, qui peut la citer.
export const DELIVERY_SELECT = {
  id: true,
  submissionId: true,
  kind: true,
  targetUrl: true,
  status: true,
  attempts: true,
  responseCode: true,
  createdAt: true,
  nextAttemptAt: true,
  deliveredAt: true,
  submission: { select: { form: { select: { slug: true } } } },
} satisfies Prisma.DeliverySelect;

export function publicDelivery(delivery: Prisma.DeliveryGetPayload<{ select: typeof DELIVERY_SELECT }>) {
  return {
    id: delivery.id,
    form: delivery.submission.form.slug,
    submissionId: delivery.submissionId,
    channel: delivery.kind === "WEBHOOK" ? (connectorIdOf(delivery.targetUrl) ?? "webhook") : "email",
    status: delivery.status.toLowerCase(),
    attempts: delivery.attempts,
    responseCode: delivery.responseCode,
    createdAt: delivery.createdAt.toISOString(),
    nextAttemptAt: delivery.status === "PENDING" ? delivery.nextAttemptAt.toISOString() : null,
    deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
  };
}

export function publicAttachment(base: string, form: FormRef, submission: SubmissionRef, attachment: AttachmentRow): PublicAttachment {
  return {
    url: attachmentUrl(base, {
      form: formRef(form),
      submission: submissionRef(submission),
      storageKey: attachment.storageKey,
      fileName: attachment.fileName,
    }),
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    sizeBytes: attachment.sizeBytes,
  };
}

export function publicSubmission(
  base: string,
  form: FormRef,
  submission: SubmissionRef & { createdAt: Date; data: unknown },
  attachments: AttachmentRow[],
): PublicSubmission {
  return {
    id: submission.id,
    createdAt: submission.createdAt.toISOString(),
    data: submission.data,
    attachments: attachments.map((attachment) => publicAttachment(base, form, submission, attachment)),
  };
}
