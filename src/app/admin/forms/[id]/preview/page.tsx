import type { CSSProperties } from "react";
import Link from "next/link";
import { adminPath } from "@/lib/admin-path";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-dal";
import type { FormioSchema } from "@/lib/jotform/import";
import { normalizeSubmitLabels } from "@/lib/submit-label";
import { adminTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { getTheme, themeStyle } from "@/lib/theme";
import { currentLibraryWidgets } from "@/lib/widgets/library-store";
import { schemaForPreview } from "@/lib/widgets/pinning";
import FormRenderer from "../../../../f/[slug]/FormRenderer";
import ThankYou from "../../../../f/[slug]/ThankYou";
// Styles de la page publique : importés par admin.css (form.css en « trameforms »,
// form-priorite.css en « priorite »).

export const dynamic = "force-dynamic";

export const metadata = { title: "Aperçu du brouillon" };

// Aperçu du brouillon (B3) : ce que verra le répondant, rendu avec le renderer public mais ALTCHA
// désactivé, sans envoi ni suivi de visite (prop `preview`). Un bandeau rappelle qu'aucune réponse
// n'est enregistrée. Le brouillon est la version non publiée ; sans brouillon, rien à prévisualiser.
export default async function PreviewPage(props: PageProps<"/admin/forms/[id]/preview"> & { params: Promise<{ slug?: string }> }) {
  const { id, slug } = await props.params;
  const session = await requireAdmin(slug);
  const formPath = adminPath(slug, `/forms/${id}`);
  const form = await tenantDb(adminTenantContext(session), (db) =>
    db.form.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        slug: true,
        thankYouUrl: true,
        thankYouMessage: true,
        thankYouDelay: true,
        versions: { orderBy: { version: "desc" }, select: { schema: true, publishedAt: true } },
      },
    }),
  );
  if (!form) notFound();

  const notice = await tenantDb(adminTenantContext(session), (db) =>
    db.workspace.findUniqueOrThrow({ where: { id: session.workspaceId }, select: { controllerName: true, privacyNotice: true, privacyPolicyUrl: true } }),
  );
  const draft = form.versions.find((v) => v.publishedAt === null);
  const library = await tenantDb(adminTenantContext(session), (db) => currentLibraryWidgets(db, session.workspaceId));
  const preview = draft
    ? schemaForPreview(
        normalizeSubmitLabels(draft.schema as FormioSchema),
        library.map(({ widget }) => widget),
        adminPath(slug, "/widget-frame"),
      )
    : null;
  const theme = getTheme();

  return (
    <div className="tf-page" style={themeStyle(theme) as CSSProperties}>
      <div className="tf-preview-banner" role="status">
        Aperçu : aucune réponse n&rsquo;est enregistrée.
      </div>
      <main className="tf-main">
        <div className="tf-card">
          <h1>{form.title}</h1>
          {preview ? (
            <>
              {preview.problems.map((problem) => (
                <p key={problem} className="tf-alert" role="alert">
                  {problem}
                </p>
              ))}
              <FormRenderer slug={form.slug} schema={preview.schema} notice={notice} preview />
            </>
          ) : (
            <div className="tf-preview-empty">
              <p>Aucun brouillon à prévisualiser.</p>
              <Link className="tf-btn tf-btn-secondary" href={formPath}>
                Retour au formulaire
              </Link>
            </div>
          )}
        </div>
        {/* L'aperçu n'envoie rien : la page de remerciement y est donc montrée à part, avec les
            réglages enregistrés (une redirection la remplace). */}
        <section className="tf-card tf-preview-after" id="remerciement" aria-labelledby="tf-preview-after-title">
          <h2 id="tf-preview-after-title">Après l&rsquo;envoi</h2>
          {form.thankYouUrl ? (
            <p>
              Le visiteur est redirigé vers <span className="tf-mono">{form.thankYouUrl}</span>. La page de remerciement
              intégrée n&rsquo;est pas affichée.
            </p>
          ) : (
            <>
              <p>Le visiteur voit cette page, suivie du récapitulatif de ses réponses.</p>
              <ThankYou message={form.thankYouMessage} delay={form.thankYouDelay} />
            </>
          )}
        </section>
        <p className="tf-preview-back">
          <Link href={formPath}>Retour au formulaire</Link>
        </p>
      </main>
    </div>
  );
}
