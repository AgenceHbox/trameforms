import { Fragment, type ReactNode } from "react";
import Link from "next/link";
import { frenchDateFormat } from "@/lib/date-format";
import { adminPath } from "@/lib/admin-path";
import { can } from "@/lib/auth/authz";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-dal";
import { displayData, displayRules, visibleAttachments } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { attachmentUrl, formRef, submissionRef } from "@/lib/uploads";
import { humanizeKey, shownEntries } from "@/lib/widgets/readable-value";
import AdminShell from "../../../../shell";
import RetryDelivery from "./RetryDelivery";

export const dynamic = "force-dynamic";

export const metadata = { title: "Réponse" };

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

const deliveryLabel = { PENDING: "en attente", DELIVERED: "transmise", FAILED: "échouée" } as const;

// Libellé de la cible d'une livraison : e-mails (V2.1) ou destination webhook/connecteur.
const deliveryTargetLabel: Record<string, string> = {
  EMAIL_CONFIRMATION: "E-mail de confirmation au répondant",
  EMAIL_ADMIN: "Notification e-mail à l'administrateur",
};

// Valeur d'une réponse : un objet (adresse, widget, ligne de grille) est montré information par
// information, jamais en JSON. Une image encodée n'est pas réaffichée.
function AnswerValue({ value }: { value: unknown }): ReactNode {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (typeof value !== "object") return /^data:/i.test(String(value)) ? "—" : String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    if (value.every((item) => item === null || typeof item !== "object")) return value.map(String).join(", ");
    return (
      <ol>
        {value.map((item, index) => (
          <li key={index}>
            <AnswerValue value={item} />
          </li>
        ))}
      </ol>
    );
  }
  const entries = shownEntries(value);
  if (entries.length === 0) return "—";
  return (
    <dl className="tf-deflist">
      {entries.map(([key, item]) => (
        <Fragment key={key}>
          <dt>{humanizeKey(key)}</dt>
          <dd>
            <AnswerValue value={item} />
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

export default async function SubmissionPage(props: PageProps<"/admin/forms/[id]/submissions/[submissionId]"> & { params: Promise<{ slug?: string }> }) {
  const { id, submissionId, slug } = await props.params;
  const session = await requireAdmin(slug);
  const formPath = adminPath(slug, `/forms/${id}`);
  const submission = await tenantDb(adminTenantContext(session), (db) =>
    db.submission.findUnique({
      where: { id: submissionId },
      include: {
        form: true,
        formVersion: { select: { version: true, schema: true } },
        attachments: { orderBy: { createdAt: "asc" } },
        deliveries: { orderBy: { createdAt: "desc" } },
      },
    }),
  );
  // La soumission doit appartenir au formulaire de l'URL : pas de consultation croisée.
  if (!submission || submission.formId !== id) notFound();

  // Même règle que le PDF : un champ exclu n'est pas listé, une valeur exclue imbriquée devient « — ».
  const rules = displayRules(submission.formVersion.schema);
  const rows = Object.entries(displayData(submission.data, rules, "parsed")).filter(([key]) => !rules.excluded.has(key));
  const attachments = visibleAttachments(submission.attachments, rules.excluded);
  const refs = {
    form: formRef(submission.form),
    submission: submissionRef(submission),
  };

  return (
    <AdminShell session={session}>
      <div className="tf-page-head">
        <h1>Réponse du {dateFormat.format(submission.createdAt)}</h1>
        <div className="tf-page-actions">
          {can(session.role, "submissions:read") && (
            <a className="tf-btn tf-btn-secondary" href={`${formPath}/submissions/${submissionId}/pdf`} download>
              Télécharger le PDF
            </a>
          )}
          <Link className="tf-btn tf-btn-secondary" href={`${formPath}/submissions`}>
            Toutes les réponses
          </Link>
        </div>
      </div>

      <div className="tf-card-admin">
        <h2>Données</h2>
        <dl className="tf-deflist">
          <dt>Formulaire</dt>
          <dd>
            <Link href={formPath}>{submission.form.title}</Link> — version v
            {submission.formVersion.version}
          </dd>
          <dt>Référence</dt>
          <dd className="tf-mono">{submission.externalId ?? submission.id}</dd>
          <dt>Clé d&rsquo;idempotence</dt>
          <dd className="tf-mono">{submission.idempotencyKey}</dd>
        </dl>
        <div className="tf-table-wrap" style={{ marginTop: "1rem" }}>
          <table>
            <thead>
              <tr>
                <th scope="col">Champ</th>
                <th scope="col">Valeur</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, value]) => (
                <tr key={key}>
                  <td>
                    <span className="tf-mono">{key}</span>
                  </td>
                  <td>
                    <div className="tf-answer">
                      <AnswerValue value={value} />
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={2}>Aucune donnée.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {rules.excluded.size > 0 && (
          <p className="tf-muted" style={{ marginTop: "1rem" }}>
            Les mots de passe, les signatures et les champs masqués ou protégés ne sont pas affichés, ni les
            fichiers qui y ont été déposés.
          </p>
        )}
      </div>

      {attachments.length > 0 && (
        <div className="tf-card-admin">
          <h2>Pièces jointes</h2>
          <ul>
            {attachments.map((attachment) => (
              <li key={attachment.id}>
                <a
                  href={attachmentUrl("", {
                    ...refs,
                    storageKey: attachment.storageKey,
                    fileName: attachment.fileName,
                  })}
                >
                  {attachment.fileName}
                </a>{" "}
                <span className="tf-muted">
                  ({attachment.mimeType}, {Math.ceil(attachment.sizeBytes / 1024)} Ko, champ{" "}
                  <span className="tf-mono">{attachment.fieldKey}</span>)
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="tf-card-admin">
        <h2>Transmissions</h2>
        {submission.deliveries.length === 0 ? (
          <p className="tf-muted">Aucune transmission (ni webhook ni e-mail configuré à l&rsquo;envoi).</p>
        ) : (
          <div className="tf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Cible</th>
                  <th scope="col">État</th>
                  <th scope="col">Tentatives</th>
                  <th scope="col">Réponse</th>
                  <th scope="col">Dernière erreur</th>
                  <th scope="col">Prochain essai</th>
                  <th scope="col">Transmise le</th>
                  <th scope="col"></th>
                </tr>
              </thead>
              <tbody>
                {submission.deliveries.map((delivery) => (
                  <tr key={delivery.id}>
                    <td>
                      {deliveryTargetLabel[delivery.kind] ?? <span className="tf-mono">{delivery.targetUrl}</span>}
                    </td>
                    <td>
                      <span className={`tf-badge ${delivery.status === "FAILED" ? "tf-badge-failed" : ""}`}>
                        {deliveryLabel[delivery.status]}
                      </span>
                    </td>
                    <td>{delivery.attempts}</td>
                    <td>{delivery.responseCode ?? "—"}</td>
                    <td>
                      <span className="tf-mono">{delivery.lastError ?? "—"}</span>
                    </td>
                    <td>{delivery.status === "PENDING" ? dateFormat.format(delivery.nextAttemptAt) : "—"}</td>
                    <td>{delivery.deliveredAt ? dateFormat.format(delivery.deliveredAt) : "—"}</td>
                    <td>
                      {delivery.status === "FAILED" && (
                        <RetryDelivery workspaceSlug={slug} deliveryId={delivery.id} formId={id} submissionId={submission.id} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminShell>
  );
}
