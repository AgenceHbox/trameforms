// Ce que l'éditeur affiche d'un widget enregistré, relu par le serveur à l'ouverture de la page et après
// chaque action.

import type { TenantContext } from "@/lib/tenant/types";
import { getWidget, widgetUsage, type WidgetInput } from "@/lib/widgets/library-commands";
import { editorState, type EditorState } from "./editor-model";

export type WidgetView = {
  key: string;
  name: string;
  status: "DRAFT" | "ACTIVE" | "DISABLED";
  activeVersion: string | null;
  // Fiche et brouillon tels qu'ils ont été lus, à rendre à l'enregistrement.
  revision: string;
  // Vient d'un fichier : à rappeler avant de l'activer, même modifié ici.
  imported: boolean;
  // Version affichée : le brouillon s'il existe, sinon la version active. Null si son contenu a été altéré.
  shown: { version: string; checksum: string; isDraft: boolean; hosts: string[]; hosted: boolean } | null;
  state: EditorState | null;
  // Formulaires dont une version publiée contient ce widget.
  publishedForms: string[];
};

export async function loadWidgetView(ctx: TenantContext, key: string): Promise<WidgetView> {
  const [widget, usage] = await Promise.all([getWidget(ctx, key), widgetUsage(ctx, key)]);
  const hasDraft = widget.versions.some(({ publishedAt }) => publishedAt === null);
  // Un brouillon altéré n'est pas remplacé en silence par la version active.
  const version = hasDraft ? widget.draft : widget.active;
  return {
    key: widget.key,
    name: widget.name,
    status: widget.status,
    activeVersion: widget.activeVersion,
    revision: widget.revision,
    imported: widget.origin === "IMPORTED",
    shown: version && {
      version: version.version,
      checksum: version.checksum,
      isDraft: version.publishedAt === null,
      hosts: version.hosts,
      hosted: version.source.type === "hosted",
    },
    state: version && editorState(widget, version.manifest, version.source),
    publishedForms: [...new Map(usage.map(({ slug, title }) => [slug, title])).values()],
  };
}

// Contenu de la version active, pour ouvrir le brouillon suivant à l'identique, et révision lue. Null s'il y
// a déjà un brouillon, ou rien à reprendre.
export async function nextVersionInput(ctx: TenantContext, key: string): Promise<{ input: WidgetInput; revision: string } | null> {
  const { active, versions, ...card } = await getWidget(ctx, key);
  if (!active || versions.some(({ publishedAt }) => publishedAt === null)) return null;
  const { kind, settings, permissions, value, multiplePerForm, required, defaultLabel, hideLabel, height } = active.manifest;
  return {
    revision: card.revision,
    input: {
      name: card.name,
      summary: card.summary,
      description: card.description,
      category: card.category,
      icon: card.icon,
      author: card.author,
      definition: { kind, settings, permissions, value, multiplePerForm, required, defaultLabel, hideLabel, height },
      source: active.source,
    },
  };
}
