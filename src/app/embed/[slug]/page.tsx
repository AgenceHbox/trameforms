import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { closedMessage, formClosure } from "@/lib/forms";
import { loadPublicForm, publicFormTitle } from "@/lib/public-form";
import { themeStyle } from "@/lib/theme";
import ClosedNotice from "../../f/[slug]/ClosedNotice";
import FormRenderer from "../../f/[slug]/FormRenderer";
import EmbedResizer from "./EmbedResizer";
// Ordre voulu : le CSS du renderer Form.io d'abord, la base autonome ensuite (form.css), puis
// embed.css (ni en-tête ni carte : fond transparent, pleine largeur). Ni Tailwind ni Bootstrap
// sur cette route (Phase 3, lot 5).
import "@formio/js/dist/formio.form.min.css";
import "../../f/[slug]/form.css";
import "../../f/[slug]/form-priorite.css";
import "./embed.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: PageProps<"/embed/[slug]">) {
  const { slug } = await props.params;
  return { title: await publicFormTitle(slug), robots: { index: false } };
}

// Formulaire destiné à être intégré dans la page d'un site (docs/embed.md) : mêmes règles que la
// page hébergée /f/[slug] (espace de l'hôte, formulaire publié, widgets, ALTCHA, information des
// répondants), sans l'en-tête ni la carte. Les en-têtes de la route (CSP frame-ancestors) sont
// posés par src/proxy.ts.
export default async function EmbedPage(props: PageProps<"/embed/[slug]">) {
  const { slug } = await props.params;
  const form = await loadPublicForm(slug);
  if (!form) notFound();

  // Fermeture (date passée ou quota atteint) : même règle que la page hébergée, le message remplace
  // le formulaire (ni renderer Formio ni ALTCHA). Le cadre s'ajuste toujours à la hauteur du message.
  const closure = formClosure(form.form, form.form._count.submissions);

  return (
    <div className="tf-page tf-embed" style={themeStyle(form.theme) as CSSProperties}>
      <EmbedResizer />
      {closure.closed ? (
        <ClosedNotice message={closedMessage(form.form)} contact={form.form.closedContact ?? null} />
      ) : form.errors.length > 0 ? (
        <p role="alert">Ce formulaire est momentanément indisponible. Merci de réessayer plus tard.</p>
      ) : (
        <FormRenderer
          slug={slug}
          schema={form.schema}
          notice={form.notice}
          confirmationEmail={form.confirmationEmail}
          thankYou={{
            message: form.form.thankYouMessage ?? null,
            delay: form.form.thankYouDelay ?? null,
          }}
        />
      )}
    </div>
  );
}
