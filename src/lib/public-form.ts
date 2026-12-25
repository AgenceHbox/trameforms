// Lecture publique d'un formulaire : logique serveur partagée par la page hébergée (/f/[slug])
// et par la route d'intégration au site (/embed/[slug], docs/embed.md). Mêmes règles pour les deux
// (ADR 0001 §5) : l'espace vient de l'hôte de la requête (hôte inconnu en saas → 404), un formulaire
// inexistant, archivé ou sans version publiée → 404.

import { headers } from "next/headers";
import { getPublishedForm } from "@/lib/forms";
import type { FormioSchema } from "@/lib/jotform/import";
import { getPublicTenantContext, requestHost } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import type { TenantContext } from "@/lib/tenant/types";
import { pinnedLibraryWidgets } from "@/lib/widgets/library-store";
import { schemaForRender } from "@/lib/widgets/pinning";
import { normalizeSubmitLabels } from "@/lib/submit-label";
import { emailFieldsFromSchema, parseEmailSettings } from "@/lib/mail/settings";
import { workspaceTheme, type Theme } from "@/lib/theme";

type Published = NonNullable<Awaited<ReturnType<typeof getPublishedForm>>>;

// Information des répondants de l'espace (ADR 0001 §13.1), rendue côté serveur.
export type PublicFormNotice = {
  controllerName: string | null;
  privacyNotice: string | null;
  privacyPolicyUrl: string | null;
};

export type PublicForm = {
  slug: string;
  tenantCtx: TenantContext;
  form: Published["form"];
  version: Published["version"];
  notice: PublicFormNotice;
  theme: Theme;
  // Libellé du champ e-mail désigné par la confirmation au répondant (V2.1), null quand aucune
  // confirmation n'est activée : la mention d'information (art. 13 RGPD) la cite alors en une ligne.
  confirmationEmail: string | null;
  // Schéma pour le rendu : chaque widget y prend le type Formio de la version épinglée à la publication.
  schema: FormioSchema;
  // Erreurs de résolution des widgets : le formulaire n'est alors pas rendu (voir `renderAllowed`).
  errors: string[];
};

async function requestTenantContext(): Promise<TenantContext> {
  return getPublicTenantContext(requestHost(await headers()));
}

// Titre public d'un formulaire (métadonnées des deux pages) ; « Formulaire » s'il est introuvable.
export async function publicFormTitle(slug: string): Promise<string> {
  const tenantCtx = await requestTenantContext();
  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  return published?.form.title ?? "Formulaire";
}

// Formulaire publié d'un slug sur l'espace résolu par l'hôte, prêt à rendre ; null s'il est
// inexistant, archivé ou sans version publiée (l'appelant répond 404). Un hôte inconnu en saas
// lève le 404 de Next depuis `getPublicTenantContext`.
export async function loadPublicForm(slug: string): Promise<PublicForm | null> {
  const tenantCtx = await requestTenantContext();
  const published = await tenantDb(tenantCtx, (db) => getPublishedForm(db, slug));
  if (!published) return null;

  // Information des répondants de l'espace résolu par l'hôte (ADR 0001 §13.1) : rendue côté serveur
  // à partir de l'espace, jamais d'un champ fourni par le visiteur. Texte brut, lien https uniquement.
  // Le thème (nom d'en-tête, logo, couleurs) vient de la même ligne, revalidé par `workspaceTheme`.
  const { theme, name, ...notice } = await tenantDb(tenantCtx, (db) =>
    db.workspace.findUniqueOrThrow({
      where: { id: tenantCtx.workspaceId },
      select: { theme: true, name: true, controllerName: true, privacyNotice: true, privacyPolicyUrl: true },
    }),
  );

  // Widgets résolus sur la version épinglée à la publication (ADR 0002). Une version absente du
  // registre : le formulaire n'est pas rendu avec un autre code que celui qu'il a figé.
  // Repli de rendu : un ancien schéma encore stocké avec « Submit » est normalisé à l'affichage.
  // Les widgets de bibliothèque (ADR 0003) viennent de la base de l'espace et s'affichent en cadre isolé.
  const publishedSchema = published.version.schema as FormioSchema;
  const library = await tenantDb(tenantCtx, (db) => pinnedLibraryWidgets(db, tenantCtx.workspaceId, publishedSchema));
  const rendered = schemaForRender(normalizeSubmitLabels(publishedSchema), undefined, library);
  if (rendered.errors.length > 0) console.error(`Formulaire ${slug} : ${rendered.errors.join(" ; ")}`);

  // Confirmation e-mail au répondant (V2.1) : réglages relus avec le parseur strict — un réglage
  // invalide en base équivaut à « aucune confirmation » (la mention ne ment jamais). Le libellé du
  // champ désigné vient du schéma publié ; repli sur la clé si le champ a disparu du schéma.
  const emailSettings = parseEmailSettings(published.form.emailSettings);
  const confirmation = emailSettings.ok ? emailSettings.settings.confirmation : null;
  let confirmationEmail: string | null = null;
  if (confirmation) {
    const fields = emailFieldsFromSchema(published.version.schema);
    confirmationEmail = fields.find((f) => f.key === confirmation.fieldKey)?.label ?? confirmation.fieldKey;
  }

  return {
    slug,
    tenantCtx,
    form: published.form,
    version: published.version,
    notice,
    confirmationEmail,
    theme: workspaceTheme(theme, { id: tenantCtx.workspaceId, name }),
    schema: rendered.schema,
    errors: rendered.errors,
  };
}
