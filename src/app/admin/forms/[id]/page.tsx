import Link from "next/link";
import { frenchDateFormat } from "@/lib/date-format";
import { adminPath } from "@/lib/admin-path";
import { notFound } from "next/navigation";
import { getSession, requireAdmin } from "@/lib/admin-dal";
import { formClosure } from "@/lib/forms";
import { can } from "@/lib/auth/authz";
import { templateVariables } from "@/lib/mail/render";
import { mailRelayProblem } from "@/lib/mail/request";
import { emailFieldsFromSchema, NO_EMAIL_SETTINGS, parseEmailSettings } from "@/lib/mail/settings";
import { workspaceTheme } from "@/lib/theme";
import { normalizeSubmitLabels } from "@/lib/submit-label";
import { publishSummary } from "@/lib/submissions-view";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { countQuestions } from "@/lib/drafts";
import { enabledExtraWidgets } from "@/lib/widgets/extras";
import { libraryEditorWidget } from "@/lib/widgets/library-palette";
import { currentLibraryWidgets } from "@/lib/widgets/library-store";
import AdminShell from "../../shell";
import CopyPublicLink from "../../CopyPublicLink";
import DuplicateForm from "../../DuplicateForm";
import EmbedSnippet from "./EmbedSnippet";
import FormBuilder from "./FormBuilder";
import MappingEditor from "./MappingEditor";
import PublishControls from "./PublishControls";
import SettingsForm from "./SettingsForm";
import ThemeEditor from "./ThemeEditor";
import { describeFields, twentyConfig } from "@/lib/connectors/twenty";

export const dynamic = "force-dynamic";

// La métadonnée est calculée indépendamment de la page : elle vérifie la session elle-même avant
// toute lecture en base (un visiteur anonyme n'obtient qu'un titre générique).
export async function generateMetadata(props: PageProps<"/admin/forms/[id]"> & { params: Promise<{ slug?: string }> }) {
  const { slug } = await props.params;
  const session = await getSession(slug);
  if (!session) return { title: "Formulaire" };
  const { id } = await props.params;
  const form = await tenantDb(adminTenantContext(session), (db) => db.form.findUnique({ where: { id }, select: { title: true } }));
  return { title: form?.title ?? "Formulaire" };
}

const dateFormat = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });

// Trois étapes du formulaire (G5) : Construire · Réglages · Publier et intégrer.
const STEPS = [
  { key: "build", num: 1, label: "Construire" },
  { key: "settings", num: 2, label: "Réglages" },
  { key: "publish", num: 3, label: "Publier et intégrer" },
] as const;

type StepKey = (typeof STEPS)[number]["key"];

function stepOf(value: string | string[] | undefined): StepKey {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "settings" || raw === "publish" ? raw : "build";
}

export default async function FormAdminPage(props: PageProps<"/admin/forms/[id]"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await props.params;
  const session = await requireAdmin(slug);
  const formPath = adminPath(slug, `/forms/${id}`);
  const search = await props.searchParams;
  const step = stepOf(search.step);

  const form = await tenantDb(adminTenantContext(session), (db) =>
    db.form.findUnique({
      where: { id },
      include: {
        workspace: { select: { id: true, name: true, theme: true } },
        versions: {
          orderBy: { version: "desc" },
          include: { _count: { select: { submissions: true } } },
        },
        _count: { select: { submissions: true } },
      },
    }),
  );
  if (!form) notFound();

  const endpoints = await tenantDb(adminTenantContext(session), (db) =>
    db.webhookEndpoint.findMany({ select: { id: true, url: true, enabled: true }, orderBy: { url: "asc" } }),
  );

  // Désactivés compris : ceux que le brouillon contient déjà restent réglables.
  const library = await tenantDb(adminTenantContext(session), (db) => currentLibraryWidgets(db, session.workspaceId, { includeDisabled: true }));

  const draft = form.versions.find((v) => v.publishedAt === null) ?? null;
  const latestPublished = form.versions.find((v) => v.publishedAt !== null) ?? null;
  const summary = publishSummary((draft?.schema ?? { components: [] }) as object);

  // Réglages e-mail (lus défensivement : un JSON invalide en base retombe sur « aucun e-mail »).
  const emailParsed = parseEmailSettings(form.emailSettings);
  const email = emailParsed.ok ? emailParsed.settings : NO_EMAIL_SETTINGS;
  const emailFields = emailFieldsFromSchema((draft ?? latestPublished)?.schema);

  // État d'ouverture (fermé / fermeture programmée / ouvert).
  const closure = formClosure(form, form._count.submissions);
  let stateLabel: string | null = null;
  if (form.status === "PUBLISHED") {
    if (closure.closed) {
      stateLabel = closure.reason === "limit" ? "Fermé (limite de réponses atteinte)" : "Fermé";
    } else if (form.closeAt) {
      stateLabel = `Fermeture programmée le ${dateFormat.format(form.closeAt)}`;
    } else {
      stateLabel = "Ouvert";
    }
  }

  const stepHref = (key: StepKey) => `${formPath}${key === "build" ? "" : `?step=${key}`}`;
  const statusLabel = form.status === "PUBLISHED" ? "Publié" : form.status === "ARCHIVED" ? "Archivé" : "Brouillon";
  // Éditeur pleine enveloppe (lot 4) : la barre de l'éditeur remplace l'en-tête de page quand un
  // brouillon est ouvert sur l'étape Construire. Bandeau de réussite après publication (?publie=,
  // posé par la barre avant que le brouillon publié ne disparaisse).
  const editorMode = step === "build" && draft !== null;
  const publishedParam = Array.isArray(search.publie) ? search.publie[0] : search.publie;
  const publishedVersion = publishedParam && /^\d+$/.test(publishedParam) ? publishedParam : null;
  const crmConfigured =
    form.crmMapping !== null && typeof form.crmMapping === "object" && Object.keys(form.crmMapping).length > 0;

  return (
    <AdminShell session={session}>
      {publishedVersion && (
        <div className="tf-published-success" role="status">
          <p>
            <strong>La version {publishedVersion} est publiée et figée.</strong>
          </p>
          <CopyPublicLink slug={form.slug} />
          <Link className="tf-btn tf-btn-secondary" href={`/f/${form.slug}`}>
            Voir la page publique
          </Link>
        </div>
      )}

      {!editorMode && (
        <div className="tf-page-head">
          <h1>{form.title}</h1>
          <span className={`tf-badge tf-badge-${form.status.toLowerCase()}`}>{statusLabel}</span>
          <div className="tf-page-actions">
            <Link className="tf-btn tf-btn-secondary" href={`${formPath}/dashboard`}>
              Tableau de bord
            </Link>
            <Link className="tf-btn tf-btn-secondary" href={`${formPath}/submissions`}>
              Réponses ({form._count.submissions})
            </Link>
            {form.status === "PUBLISHED" && (
              <><CopyPublicLink slug={form.slug} /><Link className="tf-btn tf-btn-secondary" href={`/f/${form.slug}`}>Voir la page publique</Link></>
            )}
          </div>
        </div>
      )}

      {(step === "publish" || (step === "build" && !draft)) && <div className="tf-form-steps-bar">
        <span className="tf-form-status">
          {draft ? (
            <>
              Brouillon v{draft.version} <span className="tf-form-status-muted">· {latestPublished ? "en cours" : "non publié"}</span>
            </>
          ) : (
            <>Aucun brouillon ouvert</>
          )}
        </span>
        {draft && (
          <Link className="tf-btn tf-btn-secondary" href={`${formPath}/preview`}>
            Voir l&rsquo;aperçu du brouillon
          </Link>
        )}
        <PublishControls
          workspaceSlug={slug}
          formId={form.id}
          draftId={draft?.id ?? null}
          draftVersion={draft?.version ?? null}
          baseVersion={latestPublished?.version ?? null}
          fieldCount={summary.fieldCount}
          hasSubmitButton={summary.hasSubmitButton}
          slug={form.slug}
          questionCount={countQuestions(draft?.schema)}
        />
      </div>}

      <nav className="tf-steps-nav" aria-label="Étapes du formulaire">
        {STEPS.map((s) => (
          <Link key={s.key} href={stepHref(s.key)} aria-current={step === s.key ? "page" : undefined}>
            {s.num} · {s.label}
          </Link>
        ))}
      </nav>

      {step === "build" && (
        <section className="tf-step" aria-label="Construire">
          {draft ? (
            <>
              <FormBuilder
                key={draft.id}
                workspaceSlug={slug}
                formId={form.id}
                draftId={draft.id}
                version={draft.version}
                schema={normalizeSubmitLabels(draft.schema as object)}
                title={form.title}
                formStatus={form.status}
                statusLabel={statusLabel}
                questionCount={countQuestions(draft.schema)}
                fieldCount={summary.fieldCount}
                hasSubmit={summary.hasSubmitButton}
                listHref={adminPath(slug, "")}
                previewHref={`${formPath}/preview`}
                formHref={formPath}
                extraWidgets={enabledExtraWidgets()}
                libraryWidgets={library.map((current) => libraryEditorWidget(current, adminPath(slug, "/widget-frame")))}
                formInfo={{
                  settingsHref: `${formPath}?step=settings`,
                  appearanceHref: `${formPath}?step=settings#apparence`,
                  dashboardHref: `${formPath}/dashboard`,
                  submissionsHref: `${formPath}/submissions`,
                  submissionsCount: form._count.submissions,
                  publicHref: form.status === "PUBLISHED" ? `/f/${form.slug}` : null,
                  canManageTheme: can(session.role, "theme:manage"),
                  workspaceName: form.workspace.name,
                  stateLabel,
                  crmConfigured,
                }}
              />
              <div className="tf-card-admin">
                <h2>Versions</h2>
                <div className="tf-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Version</th>
                        <th scope="col">État</th>
                        <th scope="col">Réponses</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.versions.map((version) => (
                        <tr key={version.id}>
                          <td>v{version.version}</td>
                          <td>
                            {version.publishedAt ? (
                              <>
                                <span className="tf-badge tf-badge-published">publiée, figée</span>{" "}
                                <span className="tf-muted">le {dateFormat.format(version.publishedAt)}</span>
                              </>
                            ) : (
                              <span className="tf-badge tf-badge-draft">brouillon en cours</span>
                            )}
                          </td>
                          <td>{version._count.submissions}</td>
                        </tr>
                      ))}
                      {form.versions.length === 0 && (
                        <tr>
                          <td colSpan={3}>Aucune version.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="tf-card-admin">
                <h2>Questions</h2>
                <p className="tf-muted">
                  Aucun brouillon ouvert. Créez un brouillon pour modifier les questions.
                </p>
              </div>

              <div className="tf-card-admin">
                <h2>Versions</h2>
                <div className="tf-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Version</th>
                        <th scope="col">État</th>
                        <th scope="col">Réponses</th>
                      </tr>
                    </thead>
                    <tbody>
                      {form.versions.map((version) => (
                        <tr key={version.id}>
                          <td>v{version.version}</td>
                          <td>
                            {version.publishedAt ? (
                              <>
                                <span className="tf-badge tf-badge-published">publiée, figée</span>{" "}
                                <span className="tf-muted">le {dateFormat.format(version.publishedAt)}</span>
                              </>
                            ) : (
                              <span className="tf-badge tf-badge-draft">brouillon en cours</span>
                            )}
                          </td>
                          <td>{version._count.submissions}</td>
                        </tr>
                      ))}
                      {form.versions.length === 0 && (
                        <tr>
                          <td colSpan={3}>Aucune version.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {step === "settings" && (
        <section className="tf-step" aria-label="Réglages">
          <div className="tf-card-admin">
            <h2>Réglages</h2>
            <SettingsForm
              workspaceSlug={slug}
              formId={form.id}
              initial={{
                title: form.title,
                slug: form.slug,
                webhookUrl: form.webhookUrl ?? "",
                webhookEndpointId: form.webhookEndpointId ?? "",
                thankYouUrl: form.thankYouUrl ?? "",
                thankYouMessage: form.thankYouMessage ?? "",
                thankYouDelay: form.thankYouDelay ?? "",
                payloadFormat: form.payloadFormat,
                legacyFormId: form.legacyFormId ?? "",
                closeAt: form.closeAt ? form.closeAt.toISOString().slice(0, 16) : "",
                maxSubmissions: form.maxSubmissions?.toString() ?? "",
                closedMessage: form.closedMessage ?? "",
                closedContact: form.closedContact ?? "",
                emailConfirmEnabled: email.confirmation !== null,
                emailConfirmFieldKey: email.confirmation?.fieldKey ?? "",
                emailConfirmSubject: email.confirmation?.subject ?? "",
                emailConfirmBody: email.confirmation?.body ?? "",
                emailAdminEnabled: email.adminNotification !== null,
                emailAdminAddress: email.adminNotification?.address ?? "",
                emailAdminSubject: email.adminNotification?.subject ?? "",
                emailAdminBody: email.adminNotification?.body ?? "",
                emailAdminPdf: email.adminNotification?.pdf ?? "none",
              }}
              endpoints={endpoints}
              emailFields={emailFields}
              emailVariables={templateVariables((draft ?? latestPublished)?.schema)}
              mailProblem={mailRelayProblem()}
              previewHref={`${formPath}/preview`}
              archived={form.status === "ARCHIVED"}
              stateLabel={stateLabel}
            />
          </div>

          {can(session.role, "theme:manage") && (
            <div className="tf-card-admin" id="apparence">
              <h2>Thème des formulaires</h2>
              <ThemeEditor
                formId={form.id}
                workspaceName={form.workspace.name}
                title={form.title}
                initial={workspaceTheme(form.workspace.theme, form.workspace)}
              />
            </div>
          )}

          <div className="tf-card-admin">
            <h2>Relier les réponses au CRM</h2>
            <MappingEditor
              workspaceSlug={slug}
              formId={form.id}
              fields={describeFields((draft ?? latestPublished)?.schema)}
              initialMapping={form.crmMapping}
              revision={form.crmMappingRevision}
              configured={twentyConfig().url !== null}
              connectionsHref={slug ? null : "/admin/connexions"}
            />
          </div>

          <div className="tf-card-admin">
            <h2>Créer une copie</h2>
            <DuplicateForm workspaceSlug={slug} formId={form.id} title={form.title} />
          </div>
        </section>
      )}

      {step === "publish" && (
        <section className="tf-step" aria-label="Publier et intégrer">
          <div className="tf-card-admin">
            <h2>Publier et intégrer</h2>
            {form.status === "PUBLISHED" ? (
              <>
                <div className="tf-published-success" style={{ marginBottom: "1rem" }}>
                  <p className="tf-muted" style={{ margin: 0 }}>
                    Lien public :{" "}
                    <Link href={`/f/${form.slug}`} className="tf-mono">
                      /f/{form.slug}
                    </Link>
                  </p>
                  <CopyPublicLink slug={form.slug} />
                </div>
                <EmbedSnippet slug={form.slug} title={form.title} archived={false} />
              </>
            ) : (
              <p className="tf-muted">
                Publiez le formulaire pour obtenir son lien public et son extrait d&rsquo;intégration.
                L&rsquo;action « Publier la version » est disponible dans la barre du haut.
              </p>
            )}
          </div>
        </section>
      )}
    </AdminShell>
  );
}
