// Bibliothèque de widgets de l'administration (ADR 0003) : export, import, copie et formulaires
// utilisateurs. Mêmes règles que library-commands.ts : droit contrôlé ici, espace pris du contexte.
//
// Un import arrive toujours en brouillon : la version n'est servie à aucun visiteur tant que quelqu'un ne
// l'active pas. Rien de ce que contient le fichier n'est exécuté pendant le contrôle.

import { tenantDb, type TenantTx } from "../tenant/db";
import type { TenantContext } from "../tenant/types";
import { widgetHosts, type WidgetSource } from "./library";
import {
  assertAllowed,
  audit,
  checkCard,
  checkKey,
  checkManifest,
  checkSource,
  createWidget,
  DEFINITION_KEYS,
  draftVersion,
  getWidget,
  highestPublished,
  isUniqueViolation,
  lockWidget,
  versionData,
  versionFields,
  WidgetCommandError,
  type WidgetDefinition,
} from "./library-commands";
import { canonicalJson, readWidgetVersion, widgetChecksum } from "./library-store";
import type { WidgetManifest } from "./manifest";
import { compareSemver } from "./registry";
import { readWidgetFile, WidgetFileError, writeWidgetFile, type WidgetFileCard } from "./widget-file";
import { WIDGET_FILE_EXTENSION } from "./widget-file-messages";

// --- Export ----------------------------------------------------------------------------------------

// Fichier d'une version ; par défaut la version active, sinon le brouillon.
export async function exportWidget(ctx: TenantContext, key: string, version?: string): Promise<{ fileName: string; text: string }> {
  assertAllowed(ctx, "widgets:read");
  return tenantDb(ctx, async (db) => {
    const { workspaceId } = ctx;
    const widget = await db.widget.findFirst({ where: { key, workspaceId } });
    if (!widget) throw new WidgetCommandError("not_found");
    const asked = version ?? widget.activeVersion;
    const row = await db.widgetVersion.findFirst({
      where: { workspaceId, widgetId: widget.id, ...(asked ? { version: asked } : { publishedAt: null }) },
      select: versionFields,
    });
    const loaded = row && readWidgetVersion(row);
    if (!loaded) throw new WidgetCommandError("version_not_found");
    const { description, category, icon, demoUrl, videoUrl, screenshot, accessible } = widget;
    const card = { description, category, icon, demoUrl, videoUrl, screenshot, accessible };
    return {
      fileName: `${key}-${loaded.version}${WIDGET_FILE_EXTENSION}`,
      text: writeWidgetFile({ card, manifest: loaded.manifest, source: loaded.source }),
    };
  });
}

// --- Import ----------------------------------------------------------------------------------------

const FILE_MANIFEST_KEYS = new Set<string>([...DEFINITION_KEYS, "id", "version", "contractVersion", "runtime", "label", "description", "author"]);

// Contrôle complet du contenu, sans accès à la base. Le manifeste est gardé tel quel : l'export d'un
// widget importé redonne le même fichier.
function checkFile(bytes: Uint8Array) {
  const file = readWidgetFile(bytes);
  const extra = Object.keys(file.manifest).filter((name) => !FILE_MANIFEST_KEYS.has(name));
  if (extra.length > 0 || file.manifest.runtime !== "iframe") throw new WidgetFileError("invalid_shape");
  const manifest = checkManifest(file.manifest);
  checkKey(manifest.id);
  draftVersion(manifest.version, undefined, undefined);
  const card = checkCard({ ...file.card, name: manifest.label, summary: manifest.description, author: manifest.author });
  const source = checkSource(file.source);
  // Un champ en trop, une adresse non normalisée ou un nom entouré d'espaces ne sont pas corrigés en silence.
  const kept = { source, card };
  const given = { source: file.source, card: { ...file.card, name: manifest.label, summary: manifest.description, author: manifest.author } };
  if (canonicalJson(kept) !== canonicalJson(given)) throw new WidgetFileError("invalid_shape");
  const { demoUrl, videoUrl, screenshot, accessible } = file.card;
  return { card, presentation: { demoUrl, videoUrl, screenshot, accessible }, manifest, source, checksum: file.checksum, data: versionData(card, manifest, source) };
}

type CheckedFile = ReturnType<typeof checkFile>;

// Widget déjà présent que ce fichier met à jour ; null pour un nouveau widget. Lève si l'import est refusé.
async function findUpdated(db: TenantTx, ctx: TenantContext, { manifest, source }: CheckedFile) {
  const { workspaceId } = ctx;
  const widget = await db.widget.findFirst({ where: { workspaceId, key: manifest.id } });
  if (!widget) return null;
  const versions = await db.widgetVersion.findMany({ where: { workspaceId, widgetId: widget.id }, select: { version: true, checksum: true, publishedAt: true } });
  const same = versions.find(({ version }) => version === manifest.version);
  if (same) throw new WidgetFileError(same.checksum === widgetChecksum(manifest, source) ? "same_version" : "version_conflict");
  if (widget.origin !== "IMPORTED") throw new WidgetFileError("key_taken", [`« ${widget.name} » (${widget.key}).`]);
  const highest = await highestPublished(db, ctx, widget.id);
  if (highest && compareSemver(manifest.version, highest) < 0) throw new WidgetFileError("older_version", [`${highest}.`]);
  const draft = versions.find(({ publishedAt }) => publishedAt === null);
  if (draft) throw new WidgetFileError("draft_open", [`${draft.version}.`]);
  return widget;
}

export type WidgetFileSummary = {
  // Empreinte du fichier vérifié : l'installation exige la même.
  checksum: string;
  key: string;
  version: string;
  name: string;
  summary: string;
  description: string;
  author: string;
  category: string;
  icon: string;
  presentation: WidgetPresentation;
  access: WidgetAccess;
  // Widget déjà importé que ce fichier met à jour.
  updates: { name: string; author: string; activeVersion: string | null } | null;
};

// Partie facultative de la fiche : liens, capture et déclaration d'accessibilité de l'auteur.
export type WidgetPresentation = Pick<WidgetFileCard, "demoUrl" | "videoUrl" | "screenshot" | "accessible">;

// Ce qu'un widget demande, à montrer avant de l'activer.
export type WidgetAccess = {
  hostedUrl: string | null;
  hosts: string[];
  permissions: { id: string; hosts: string[]; reason: string }[];
};

export function widgetAccess(manifest: Pick<WidgetManifest, "permissions">, source: WidgetSource | null): WidgetAccess {
  const hostedUrl = source?.type === "hosted" ? source.url : null;
  return {
    hostedUrl,
    hosts: widgetHosts(manifest, hostedUrl),
    permissions: manifest.permissions.map(({ id, hosts, raison }) => ({ id, hosts: hosts ?? [], reason: raison })),
  };
}

// Vérifie un fichier et décrit ce qui serait installé. N'écrit rien.
export async function inspectWidgetFile(ctx: TenantContext, bytes: Uint8Array): Promise<WidgetFileSummary> {
  assertAllowed(ctx, "widgets:write");
  const file = checkFile(bytes);
  const updated = await tenantDb(ctx, (db) => findUpdated(db, ctx, file));
  const { name, summary, description, author, category, icon } = file.card;
  return {
    checksum: file.checksum,
    key: file.manifest.id,
    version: file.manifest.version,
    name,
    summary,
    description,
    author,
    category,
    icon,
    presentation: file.presentation,
    access: widgetAccess(file.manifest, file.source),
    updates: updated && { name: updated.name, author: updated.author, activeVersion: updated.activeVersion },
  };
}

// Installe le fichier en brouillon, après l'avoir recontrôlé en entier. `checksum` est l'empreinte montrée
// à la personne : un fichier remplacé entre-temps est refusé.
export async function importWidget(ctx: TenantContext, bytes: Uint8Array, checksum: string): Promise<{ key: string; version: string }> {
  assertAllowed(ctx, "widgets:write");
  const file = checkFile(bytes);
  if (file.checksum !== checksum) throw new WidgetFileError("changed");
  const { card, data, manifest } = file;
  const key = manifest.id;
  const { workspaceId } = ctx;
  try {
    await tenantDb(ctx, async (db) => {
      const found = await findUpdated(db, ctx, file);
      let widgetId: string;
      if (found) {
        widgetId = (await lockWidget(db, ctx, key)).id;
        // L'état a pu changer avant le verrou.
        await findUpdated(db, ctx, file);
        await db.widget.update({ where: { id: widgetId }, data: card });
      } else {
        widgetId = (await db.widget.create({ data: { ...card, key, origin: "IMPORTED", workspaceId } })).id;
      }
      await db.widgetVersion.create({ data: { ...data, widgetId, workspaceId } });
      await audit(db, ctx, "widget.import", `${key}@${manifest.version}`);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new WidgetCommandError("key_taken");
    throw error;
  }
  return { key, version: manifest.version };
}

// --- Copie -----------------------------------------------------------------------------------------

const MAX_COPIES = 20;

// Identifiant d'une copie : « perso.compteur » → « perso.compteur-copie », puis « -copie-2 »…
function copyKey(key: string, attempt: number): string {
  const suffix = attempt === 1 ? "-copie" : `-copie-${attempt}`;
  const cut = key.lastIndexOf(".") + 1;
  return `${key.slice(0, cut)}${key.slice(cut, cut + 40 - suffix.length).replace(/-+$/, "")}${suffix}`;
}

// Nouveau widget modifiable, en brouillon 1.0.0, à partir de la version active (sinon du brouillon). La
// copie garde l'origine : le code d'un tiers reste signalé comme tel, sur la fiche et à l'activation.
export async function duplicateWidget(ctx: TenantContext, key: string): Promise<{ key: string }> {
  assertAllowed(ctx, "widgets:write");
  const widget = await getWidget(ctx, key);
  const from = widget.active ?? widget.draft;
  if (!from) throw new WidgetCommandError("version_not_found");
  const { summary, description, category, icon, author, demoUrl, videoUrl, screenshot, accessible, origin } = widget;
  const input = {
    // Coupé sans laisser la moitié d'un emoji, que la base refuserait.
    name: `${widget.name.slice(0, 72).replace(/[\ud800-\udbff]$/, "").trimEnd()} (copie)`,
    summary,
    description,
    category,
    icon,
    author,
    demoUrl,
    videoUrl,
    screenshot,
    accessible,
    origin,
    definition: from.manifest as WidgetDefinition,
    source: from.source,
  };
  for (let attempt = 1; attempt <= MAX_COPIES; attempt += 1) {
    try {
      return { key: (await createWidget(ctx, { ...input, key: copyKey(key, attempt) })).key };
    } catch (error) {
      if (!(error instanceof WidgetCommandError && error.code === "key_taken")) throw error;
    }
  }
  throw new WidgetCommandError("key_taken");
}

// --- Formulaires utilisateurs ----------------------------------------------------------------------

export type WidgetFormUse = { id: string; title: string; published: boolean; draft: boolean };

const USE_PATHS = {
  // Widget de bibliothèque : la référence est posée dès le brouillon.
  key: "$.**.trameformsWidget ? (@.id == $value)",
  // Widget livré avec Trameforms : reconnu à son type de composant.
  type: "$.**.type ? (@ == $value)",
};

// Formulaires dont une version contient le widget. `published` compte toutes les versions publiées, même
// remplacées : ce sont elles qui interdisent la suppression.
export async function widgetForms(ctx: TenantContext, by: keyof typeof USE_PATHS, value: string): Promise<WidgetFormUse[]> {
  assertAllowed(ctx, "widgets:read");
  return tenantDb(ctx, (db) =>
    db.$queryRaw<WidgetFormUse[]>`
      SELECT f."id", f."title", bool_or(v."publishedAt" IS NOT NULL) AS "published", bool_or(v."publishedAt" IS NULL) AS "draft"
      FROM "FormVersion" v JOIN "Form" f ON f."id" = v."formId" AND f."workspaceId" = v."workspaceId"
      WHERE v."workspaceId" = ${ctx.workspaceId}
        AND jsonb_path_exists(v."schema", ${USE_PATHS[by]}::jsonpath, jsonb_build_object('value', ${value}::text))
      GROUP BY f."id", f."title" ORDER BY f."title", f."id"`,
  );
}
