// Fonctions serveur de la bibliothèque de widgets (ADR 0003), communes à l'administration, à l'import et
// aux plugins. Chacune contrôle le droit de l'acteur du contexte, puis travaille dans l'espace de ce
// contexte (`tenantDb`) : l'appelant ne choisit jamais l'espace.
//
// Lecture : tout membre de l'espace, ou une clé API « forms:read ». Écriture : rôles « widgets:write »
// (propriétaire et administrateur) ; aucune clé API ne peut écrire un widget.

import { createHash } from "node:crypto";
import { Prisma, type Widget } from "@/generated/prisma/client";
import { can } from "../auth/authz";
import { schemaCode } from "../schema-code";
import { tenantDb, type TenantTx } from "../tenant/db";
import type { TenantContext } from "../tenant/types";
import { hostedWidgetUrl, WIDGET_CATEGORIES, WIDGET_SETTINGS_KEY, widgetHosts, type WidgetCategory, type WidgetSource } from "./library";
import { WIDGET_COMMAND_MESSAGES, type WidgetCommandCode } from "./library-messages";
import { libraryPaletteWidget, type LibraryPaletteWidget } from "./library-palette";
import { canonicalJson, currentLibraryWidgets, readWidgetVersion, widgetChecksum, type LoadedWidgetVersion } from "./library-store";
import { parseWidgetManifest, type WidgetManifest } from "./manifest";
import { compareSemver, loadWidgetRegistry } from "./registry";

export const MAX_WIDGET_SOURCE_BYTES = 256 * 1024;
const MAX_WIDGET_MANIFEST_BYTES = 64 * 1024;
export const MAX_WIDGET_SCREENSHOT_BYTES = 300 * 1024;

const KEY_PATTERN = /^[a-z][a-z0-9-]{1,38}[a-z0-9](\.[a-z][a-z0-9-]{1,38}[a-z0-9])?$/;
const VERSION_PATTERN = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const ICON_PATTERN = /^[a-z][a-z0-9-]{0,39}$/;
// Préfixe des widgets livrés avec Trameforms, et noms pris par les adresses de l'administration :
// /admin/widgets/new (création) et /admin/widgets/fiche/<identifiant>.
const RESERVED_KEY = /^(?:hbox(?:\.|$)|(?:new|fiche)$)/;
const FIRST_VERSION = "1.0.0";

export class WidgetCommandError extends Error {
  constructor(readonly code: WidgetCommandCode, readonly details: string[] = []) {
    super([WIDGET_COMMAND_MESSAGES[code], ...details].join(" "));
    this.name = "WidgetCommandError";
  }
}

// Partie du manifeste choisie par l'auteur. Le reste (identifiant, version, nom, auteur, contrat) est
// composé par le serveur : la fiche et le manifeste ne peuvent pas diverger.
export type WidgetDefinition = Pick<WidgetManifest, "kind" | "settings" | "permissions"> &
  Partial<Pick<WidgetManifest, "value" | "multiplePerForm" | "required" | "defaultLabel" | "hideLabel" | "height">>;

export type WidgetInput = {
  name: string;
  summary: string;
  description?: string;
  category: string;
  icon: string;
  author: string;
  // Présentation facultative : absente, elle ne change pas ; null ou vide, elle est retirée.
  demoUrl?: string | null;
  videoUrl?: string | null;
  screenshot?: string | null;
  accessible?: boolean;
  definition: WidgetDefinition;
  source: WidgetSource;
  // Numéro de la version en préparation ; proposé par le serveur s'il est absent.
  version?: string;
};

export const DEFINITION_KEYS = ["kind", "settings", "permissions", "value", "multiplePerForm", "required", "defaultLabel", "hideLabel", "height"] as const;

export function assertAllowed(ctx: TenantContext, action: "widgets:read" | "widgets:write"): void {
  const { actor } = ctx;
  const allowed =
    actor.type === "system" ||
    (actor.type === "user" && can(actor.role, action)) ||
    (actor.type === "api_key" && action === "widgets:read" && actor.scopes.includes("forms:read"));
  if (!allowed) throw new WidgetCommandError("forbidden");
}

export async function audit(db: TenantTx, ctx: TenantContext, action: string, targetId: string): Promise<void> {
  const { actor } = ctx;
  await db.auditLog.create({
    data: { workspaceId: ctx.workspaceId, actorType: actor.type, actorId: actor.type === "user" ? actor.userId : null, action, targetId },
  });
}

function boundedText(raw: unknown, min: number, max: number, code: WidgetCommandCode): string {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text.length < min || text.length > max) throw new WidgetCommandError(code);
  return text;
}

// Lien facultatif de la fiche. Jamais chargé par l'application : c'est un lien à suivre.
function checkLink(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const url = hostedWidgetUrl(raw);
  if (!url) throw new WidgetCommandError("invalid_link");
  return url;
}

const IMAGE_SIGNATURES: Record<string, (bytes: Buffer) => boolean> = {
  png: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpeg: (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  webp: (bytes) => bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP",
};

// Capture en adresse « data: » : trois formats d'image matricielle, dont le contenu correspond au type
// annoncé. Réécrite à partir des octets lus : rien d'autre ne passe dans l'adresse.
function checkScreenshot(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const maxLength = Math.ceil(MAX_WIDGET_SCREENSHOT_BYTES / 3) * 4 + 40;
  const match = typeof raw === "string" && raw.length <= maxLength ? /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(raw) : null;
  if (!match) throw new WidgetCommandError("invalid_screenshot");
  const [, format, data] = match;
  const bytes = Buffer.from(data, "base64");
  if (bytes.length > MAX_WIDGET_SCREENSHOT_BYTES || !IMAGE_SIGNATURES[format](bytes)) throw new WidgetCommandError("invalid_screenshot");
  return `data:image/${format};base64,${bytes.toString("base64")}`;
}

type WidgetCard = ReturnType<typeof checkCard>;

export function checkCard(input: Omit<WidgetInput, "definition" | "source" | "version">) {
  const card = {
    name: boundedText(input.name, 2, 80, "invalid_name"),
    summary: boundedText(input.summary, 2, 160, "invalid_summary"),
    description: boundedText(input.description ?? "", 0, 4000, "invalid_description"),
    author: boundedText(input.author, 1, 120, "invalid_author"),
    category: input.category,
    icon: input.icon,
    demoUrl: checkLink(input.demoUrl),
    videoUrl: checkLink(input.videoUrl),
    screenshot: checkScreenshot(input.screenshot),
    accessible: input.accessible === undefined ? undefined : input.accessible === true,
  };
  if (!WIDGET_CATEGORIES.includes(card.category as WidgetCategory)) throw new WidgetCommandError("invalid_category");
  if (typeof card.icon !== "string" || !ICON_PATTERN.test(card.icon)) throw new WidgetCommandError("invalid_icon");
  return card;
}

export function checkSource(source: unknown): WidgetSource {
  const raw = (source ?? {}) as Record<string, unknown>;
  if (raw.type === "hosted") {
    const url = hostedWidgetUrl(raw.url);
    if (!url) throw new WidgetCommandError("invalid_url");
    return { type: "hosted", url };
  }
  const { html, css, js } = raw;
  if (raw.type !== "inline" || typeof html !== "string" || typeof css !== "string" || typeof js !== "string") {
    throw new WidgetCommandError("invalid_source");
  }
  const code = html + css + js;
  if (code.trim() === "") throw new WidgetCommandError("invalid_source");
  if (Buffer.byteLength(code, "utf8") > MAX_WIDGET_SOURCE_BYTES) throw new WidgetCommandError("source_too_large");
  return { type: "inline", html, css, js };
}

// PostgreSQL refuse dans un texte le caractère nul et les demi-codets isolés.
function isStorable(value: unknown): boolean {
  let ok = true;
  JSON.stringify(value, (_key, item: unknown) => {
    if (typeof item === "string" && (item.includes("\u0000") || !item.isWellFormed())) ok = false;
    return item;
  });
  return ok;
}

function buildManifest(key: string, version: string, card: WidgetCard, definition: WidgetDefinition): WidgetManifest {
  const chosen = (definition ?? {}) as Record<string, unknown>;
  return checkManifest({
    ...Object.fromEntries(DEFINITION_KEYS.filter((name) => chosen[name] !== undefined).map((name) => [name, chosen[name]])),
    id: key,
    version,
    contractVersion: "^1.1",
    runtime: "iframe",
    label: card.name,
    description: card.summary,
    author: card.author,
  });
}

export function checkManifest(raw: unknown): WidgetManifest {
  const { manifest, errors } = parseWidgetManifest(raw);
  if (!manifest) throw new WidgetCommandError("invalid_manifest", errors);
  // Facultatifs dans le contrat, mais toujours écrits par l'export et lus partout dans la bibliothèque.
  if (!Array.isArray(manifest.settings)) throw new WidgetCommandError("invalid_manifest", ["manifeste : « settings » est requis (tableau vide si aucun réglage)"]);
  // Un réglage nommé comme une propriété exécutable de Formio (« json », « logic »…) ferait refuser tout
  // formulaire qui l'emploie en mode saas : signalé ici, à l'auteur.
  const reserved = manifest.settings.filter(({ key: name }) => schemaCode({ [WIDGET_SETTINGS_KEY]: { [name]: "x" } }).length > 0);
  if (reserved.length > 0) throw new WidgetCommandError("reserved_setting", [reserved.map(({ key: name }) => name).join(", ")]);
  return manifest;
}

export const isUniqueViolation = (error: unknown) => (error as { code?: string } | null)?.code === "P2002";

// Widget de l'espace, verrouillé jusqu'à la fin de la transaction : enregistrer, activer et supprimer se
// suivent au lieu de se croiser, et la suppression attend une publication en cours (library-store.ts).
export async function lockWidget(db: TenantTx, ctx: TenantContext, key: string) {
  await db.$queryRaw`SELECT "id" FROM "Widget" WHERE "workspaceId" = ${ctx.workspaceId} AND "key" = ${key} FOR UPDATE`;
  const widget = await db.widget.findFirst({ where: { key, workspaceId: ctx.workspaceId } });
  if (!widget) throw new WidgetCommandError("not_found");
  return widget;
}

export const versionFields = { id: true, version: true, manifest: true, source: true, checksum: true, publishedAt: true } as const;

export async function highestPublished(db: TenantTx, ctx: TenantContext, widgetId: string): Promise<string | undefined> {
  const rows = await db.widgetVersion.findMany({
    where: { workspaceId: ctx.workspaceId, widgetId, publishedAt: { not: null } },
    select: { version: true },
  });
  return rows.map((row) => row.version).sort(compareSemver).at(-1);
}

// Version en préparation : celle demandée (supérieure à toute version activée), sinon celle du brouillon
// ouvert, sinon la mineure suivante.
export function draftVersion(asked: string | undefined, current: string | undefined, highest: string | undefined): string {
  const version = asked ?? current ?? (highest ? `${highest.split(".")[0]}.${Number(highest.split(".")[1]) + 1}.0` : FIRST_VERSION);
  if (!VERSION_PATTERN.test(version) || (highest && compareSemver(version, highest) <= 0)) throw new WidgetCommandError("invalid_version");
  return version;
}

export function versionData(card: WidgetCard, manifest: WidgetManifest, source: WidgetSource) {
  if (!isStorable({ card, manifest, source })) throw new WidgetCommandError("invalid_source");
  if (Buffer.byteLength(JSON.stringify(manifest), "utf8") > MAX_WIDGET_MANIFEST_BYTES) throw new WidgetCommandError("invalid_manifest");
  return {
    version: manifest.version,
    manifest: manifest as unknown as Prisma.InputJsonValue,
    source: source as unknown as Prisma.InputJsonValue,
    checksum: widgetChecksum(manifest, source),
  };
}

// --- Lecture --------------------------------------------------------------------------------------

export async function listWidgets(ctx: TenantContext, filter: { activeOnly?: boolean } = {}) {
  assertAllowed(ctx, "widgets:read");
  return tenantDb(ctx, (db) =>
    db.widget.findMany({
      where: { workspaceId: ctx.workspaceId, ...(filter.activeOnly ? { status: "ACTIVE" as const } : {}) },
      orderBy: [{ name: "asc" }, { key: "asc" }],
      // La capture peut peser 300 Ko : elle se lit avec la fiche (getWidget).
      omit: { workspaceId: true, screenshot: true },
    }),
  );
}

// Widgets de l'espace pour la palette d'un éditeur (API, plugins). `includeDisabled` : aussi les widgets
// désactivés, pour régler ceux qu'un formulaire contient déjà.
export async function paletteWidgets(ctx: TenantContext, options: { includeDisabled?: boolean } = {}): Promise<LibraryPaletteWidget[]> {
  assertAllowed(ctx, "widgets:read");
  return (await tenantDb(ctx, (db) => currentLibraryWidgets(db, ctx.workspaceId, options))).map(libraryPaletteWidget);
}

export type WidgetVersionDetail = LoadedWidgetVersion & {
  // Hôtes que le widget peut joindre, à annoncer à l'écran (déclarés, plus l'hébergeur s'il est ailleurs).
  hosts: string[];
  // Empreinte à rendre à l'activation : une version que l'appelant n'a pas vue n'est pas activée à sa place.
  checksum: string;
};

function versionDetail(row: Parameters<typeof readWidgetVersion>[0]): WidgetVersionDetail | null {
  const version = readWidgetVersion(row);
  if (!version) return null;
  return { ...version, checksum: row.checksum, hosts: widgetHosts(version.manifest, version.source.type === "hosted" ? version.source.url : null) };
}

// Empreinte de tout ce que l'éditeur enregistre : la fiche, qui n'est pas versionnée, et le brouillon.
function widgetRevision(card: Pick<Widget, keyof WidgetCard>, draftChecksum: string | undefined): string {
  const { name, summary, description, author, category, icon, demoUrl, videoUrl, screenshot, accessible } = card;
  const content = { name, summary, description, author, category, icon, demoUrl, videoUrl, screenshot, accessible, draft: draftChecksum ?? null };
  return createHash("sha256").update(canonicalJson(content)).digest("hex");
}

// Fiche complète : version active et brouillon (avec leur code), historique des versions.
export async function getWidget(ctx: TenantContext, key: string) {
  assertAllowed(ctx, "widgets:read");
  return tenantDb(ctx, async (db) => {
    const widget = await db.widget.findFirst({ where: { key, workspaceId: ctx.workspaceId }, omit: { workspaceId: true } });
    if (!widget) throw new WidgetCommandError("not_found");
    const where = { workspaceId: ctx.workspaceId, widgetId: widget.id };
    const versions = await db.widgetVersion.findMany({ where, select: { id: true, version: true, publishedAt: true, createdAt: true } });
    const active = widget.activeVersion
      ? await db.widgetVersion.findFirst({ where: { ...where, version: widget.activeVersion, publishedAt: { not: null } }, select: versionFields })
      : null;
    const draft = await db.widgetVersion.findFirst({ where: { ...where, publishedAt: null }, select: versionFields });
    return {
      ...widget,
      // À rendre à l'enregistrement (saveWidgetDraft), pour ne pas écraser le travail d'un autre.
      revision: widgetRevision(widget, draft?.checksum),
      versions: versions.sort((a, b) => compareSemver(b.version, a.version)),
      active: active && versionDetail(active),
      draft: draft && versionDetail(draft),
    };
  });
}

// Formulaires dont une version publiée épingle ce widget (toutes versions confondues).
async function publishedUses(db: TenantTx, ctx: TenantContext, key: string) {
  return db.$queryRaw<{ slug: string; title: string; formVersion: number }[]>`
    SELECT f."slug", f."title", v."version" AS "formVersion"
    FROM "FormVersion" v JOIN "Form" f ON f."id" = v."formId" AND f."workspaceId" = v."workspaceId"
    WHERE v."workspaceId" = ${ctx.workspaceId} AND v."publishedAt" IS NOT NULL
      AND jsonb_path_exists(v."schema", '$.**.trameformsWidget ? (@.id == $id)', jsonb_build_object('id', ${key}::text))
    ORDER BY f."slug", v."version" DESC`;
}

export async function widgetUsage(ctx: TenantContext, key: string) {
  assertAllowed(ctx, "widgets:read");
  return tenantDb(ctx, (db) => publishedUses(db, ctx, key));
}

// --- Écriture -------------------------------------------------------------------------------------

export function checkKey(raw: unknown): string {
  const key = typeof raw === "string" ? raw.trim() : "";
  if (!KEY_PATTERN.test(key)) throw new WidgetCommandError("invalid_key");
  if (RESERVED_KEY.test(key) || loadWidgetRegistry().some((widget) => widget.id === key)) throw new WidgetCommandError("reserved_key");
  return key;
}

// Crée un widget et son premier brouillon. Rien n'est utilisable dans un formulaire avant l'activation.
export async function createWidget(ctx: TenantContext, input: WidgetInput & { key: string; origin?: "CREATED" | "IMPORTED" }) {
  assertAllowed(ctx, "widgets:write");
  const key = checkKey(input.key);
  const card = checkCard(input);
  const manifest = buildManifest(key, draftVersion(input.version, undefined, undefined), card, input.definition);
  const data = versionData(card, manifest, checkSource(input.source));
  try {
    return await tenantDb(ctx, async (db) => {
      const { workspaceId } = ctx;
      const widget = await db.widget.create({ data: { ...card, key, origin: input.origin ?? "CREATED", workspaceId } });
      const draft = await db.widgetVersion.create({ data: { ...data, widgetId: widget.id, workspaceId }, select: { id: true, version: true } });
      await audit(db, ctx, "widget.create", key);
      return { key, draft };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new WidgetCommandError("key_taken");
    throw error;
  }
}

// Enregistre le brouillon (ouvert au besoin). Les versions activées, donc les formulaires publiés, ne
// changent pas ; seule la fiche (nom, description, catégorie, icône) est mise à jour tout de suite.
//
// `expected` : `revision` rendue par getWidget. Si la fiche ou le brouillon a changé entre-temps, rien n'est
// écrit. Absent : pas de contrôle.
export async function saveWidgetDraft(ctx: TenantContext, key: string, input: WidgetInput, expected?: string) {
  assertAllowed(ctx, "widgets:write");
  const card = checkCard(input);
  return tenantDb(ctx, async (db) => {
    const { workspaceId } = ctx;
    const widget = await lockWidget(db, ctx, key);
    const current = await db.widgetVersion.findFirst({ where: { workspaceId, widgetId: widget.id, publishedAt: null }, select: { id: true, version: true, checksum: true } });
    if (expected !== undefined && widgetRevision(widget, current?.checksum) !== expected) throw new WidgetCommandError("stale_draft");
    const version = draftVersion(input.version, current?.version, await highestPublished(db, ctx, widget.id));
    const data = versionData(card, buildManifest(key, version, card, input.definition), checkSource(input.source));
    await db.widget.update({ where: { id: widget.id }, data: card });
    const draft = current
      ? await db.widgetVersion.update({ where: { id: current.id }, data, select: { id: true, version: true } })
      : await db.widgetVersion.create({ data: { ...data, widgetId: widget.id, workspaceId }, select: { id: true, version: true } });
    return { key, draft };
  });
}

// Active une version : le brouillon est figé, ou une version déjà figée est remise en service. Seules les
// prochaines publications de formulaires l'adoptent. Réactive aussi un widget désactivé. `expected` :
// empreinte de la version que l'appelant a vue ; une autre n'est pas activée à sa place.
export async function activateWidgetVersion(ctx: TenantContext, key: string, version: string, expected?: string) {
  assertAllowed(ctx, "widgets:write");
  return tenantDb(ctx, async (db) => {
    const widget = await lockWidget(db, ctx, key);
    const where = { workspaceId: ctx.workspaceId, widgetId: widget.id, version };
    const row = await db.widgetVersion.findFirst({ where, select: versionFields });
    if (!row) throw new WidgetCommandError("version_not_found");
    if (expected !== undefined && row.checksum !== expected) throw new WidgetCommandError("stale_draft");
    const loaded = readWidgetVersion(row);
    const { errors } = parseWidgetManifest(loaded?.manifest);
    if (!loaded || errors.length > 0) throw new WidgetCommandError("invalid_manifest", errors);
    if (!row.publishedAt) await db.widgetVersion.update({ where: { id: row.id }, data: { publishedAt: new Date() } });
    await db.widget.update({ where: { id: widget.id }, data: { status: "ACTIVE", activeVersion: version } });
    await audit(db, ctx, "widget.activate", `${key}@${version}`);
    return { key, version, versionId: row.id };
  });
}

// Retire le widget des palettes et des prochaines publications ; les formulaires publiés le gardent.
export async function disableWidget(ctx: TenantContext, key: string): Promise<void> {
  assertAllowed(ctx, "widgets:write");
  await tenantDb(ctx, async (db) => {
    const widget = await lockWidget(db, ctx, key);
    if (widget.status === "DISABLED") return;
    await db.widget.update({ where: { id: widget.id }, data: { status: "DISABLED" } });
    await audit(db, ctx, "widget.disable", key);
  });
}

// Supprime le widget et toutes ses versions, sauf si une version publiée d'un formulaire en dépend.
export async function deleteWidget(ctx: TenantContext, key: string): Promise<void> {
  assertAllowed(ctx, "widgets:write");
  await tenantDb(ctx, async (db) => {
    const widget = await lockWidget(db, ctx, key);
    const uses = await publishedUses(db, ctx, key);
    if (uses.length > 0) throw new WidgetCommandError("in_use", [`(${[...new Set(uses.map((use) => use.title))].join(", ")})`]);
    await db.widget.delete({ where: { id: widget.id } });
    await audit(db, ctx, "widget.delete", key);
  });
}
