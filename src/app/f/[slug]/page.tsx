import type { CSSProperties } from "react";
import { notFound } from "next/navigation";
import { closedMessage, formClosure } from "@/lib/forms";
import { loadPublicForm, publicFormTitle } from "@/lib/public-form";
import { themeStyle } from "@/lib/theme";
import ClosedNotice from "./ClosedNotice";
import FormRenderer from "./FormRenderer";
// Ordre voulu : le CSS du renderer Form.io d'abord, la base autonome ensuite (form.css la
// surcharge et fournit les primitives que Bootstrap apportait), puis form-priorite.css. Tous hors
// couche CSS : la page publique n'importe ni Tailwind ni Bootstrap (Phase 3, lot 5).
import "@formio/js/dist/formio.form.min.css";
import "./form.css";
import "./form-priorite.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: PageProps<"/f/[slug]">) {
  const { slug } = await props.params;
  return { title: await publicFormTitle(slug), robots: { index: false } };
}

export default async function FormPage(props: PageProps<"/f/[slug]">) {
  const { slug } = await props.params;
  // Lecture partagée avec la route d'intégration (/embed/[slug]) : mêmes règles, comportement inchangé.
  const form = await loadPublicForm(slug);
  if (!form) notFound();

  // En-tête : thème de l'espace (nom « Trameforms » ou celui de l'espace, logo facultatif qui porte
  // alors le nom en texte alternatif).
  const { theme } = form;
  const brand = theme.logoUrl ? (
    // Logo fixe et léger : next/image n'apporte rien ici.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="tf-logo" src={theme.logoUrl} alt={theme.name} width={170} height={54} referrerPolicy="no-referrer" />
  ) : (
    <span className="tf-brand-name">{theme.name}</span>
  );

  const header = (
    <header className="tf-header">{theme.siteUrl ? <a href={theme.siteUrl}>{brand}</a> : brand}</header>
  );

  // Fermeture (date passée ou quota atteint) : message à la place du formulaire — sans le renderer
  // Formio ni le widget ALTCHA. Sans réglage, le rendu est identique à aujourd'hui.
  const closure = formClosure(form.form, form.form._count.submissions);

  let card;
  if (closure.closed) {
    card = (
      <ClosedNotice message={closedMessage(form.form)} contact={form.form.closedContact ?? null} />
    );
  } else {
    card =
      form.errors.length > 0 ? (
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
      );
  }

  return (
    <div className="tf-page" style={themeStyle(theme) as CSSProperties}>
      {header}
      <main className="tf-main">
        <div className="tf-card">{card}</div>
      </main>
    </div>
  );
}
