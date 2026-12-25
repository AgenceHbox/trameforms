// Lecture en base des widgets de bibliothèque (ADR 0003). Le client est injecté (`tenantDb` ou script) ;
// `workspaceId` est toujours écrit dans la clause, en plus de la couche à tenant et de la RLS.

import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import type { FormioSchema } from "../jotform/import";
import { LIBRARY_WIDGET_TYPE, type WidgetSource } from "./library";
import type { WidgetManifest } from "./manifest";
import { forEachComponent, libraryWidgetId, WIDGET_PIN_KEY, type WidgetPin } from "./pinning";
import type { RegisteredWidget } from "./registry";

type Db = Prisma.TransactionClient;

// JSON à clés triées : PostgreSQL (jsonb) ne garde pas l'ordre des clés.
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item !== null && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1)))
      : item,
  );
}

export function widgetChecksum(manifest: unknown, source: unknown): string {
  return createHash("sha256").update(canonicalJson({ manifest, source })).digest("hex");
}

export type WidgetVersionRow = { id: string; version: string; manifest: unknown; source: unknown; checksum: string; publishedAt: Date | null };

export type LoadedWidgetVersion = { id: string; version: string; publishedAt: Date | null; manifest: WidgetManifest; source: WidgetSource };

// Version relue en base ; null si son contenu ne correspond plus à son empreinte (échec fermé).
export function readWidgetVersion(row: WidgetVersionRow): LoadedWidgetVersion | null {
  if (widgetChecksum(row.manifest, row.source) !== row.checksum) {
    console.error(`Version de widget ${row.id} : contenu différent de son empreinte, version ignorée.`);
    return null;
  }
  return {
    id: row.id,
    version: row.version,
    publishedAt: row.publishedAt,
    manifest: row.manifest as WidgetManifest,
    source: row.source as WidgetSource,
  };
}

export function toLibraryWidget(version: LoadedWidgetVersion): RegisteredWidget {
  return {
    id: version.manifest.id,
    version: version.version,
    type: LIBRARY_WIDGET_TYPE,
    manifeste: "base de données",
    library: { versionId: version.id, hostedUrl: version.source.type === "hosted" ? version.source.url : null },
    manifest: version.manifest,
  };
}

const loadedWidgets = (rows: WidgetVersionRow[]) =>
  rows.flatMap((row) => {
    const version = readWidgetVersion(row);
    return version ? [toLibraryWidget(version)] : [];
  });

// Versions épinglées par un schéma publié, pour le rendre et valider ses réponses. L'état du widget ne
// compte pas : le désactiver ne change pas un formulaire publié. Un schéma sans widget de bibliothèque
// ne coûte aucune requête.
export async function pinnedLibraryWidgets(db: Db, workspaceId: string, schema: FormioSchema): Promise<RegisteredWidget[]> {
  const pins = new Map<string, WidgetPin>();
  forEachComponent(schema.components, (component) => {
    const id = libraryWidgetId(component);
    const version = (component[WIDGET_PIN_KEY] as WidgetPin | undefined)?.version;
    if (id && typeof version === "string") pins.set(`${id}@${version}`, { id, version });
  });
  if (pins.size === 0) return [];
  const rows = await db.widgetVersion.findMany({
    where: {
      workspaceId,
      publishedAt: { not: null },
      OR: [...pins.values()].map(({ id, version }) => ({ version, widget: { key: id } })),
    },
  });
  return loadedWidgets(rows);
}

// Version active des widgets cités par un schéma à publier. Les lignes sont verrouillées en partage
// jusqu'à la fin de la transaction : une suppression concurrente (FOR UPDATE) attend la publication,
// puis la voit.
export async function activeLibraryWidgets(db: Db, workspaceId: string, schema: FormioSchema): Promise<RegisteredWidget[]> {
  const ids = new Set<string>();
  forEachComponent(schema.components, (component) => {
    const id = libraryWidgetId(component);
    if (id) ids.add(id);
  });
  if (ids.size === 0) return [];
  const keys = [...ids].sort();
  await db.$queryRaw`SELECT "id" FROM "Widget" WHERE "workspaceId" = ${workspaceId} AND "key" = ANY(${keys}) ORDER BY "id" FOR SHARE`;
  const widgets = await db.widget.findMany({
    where: { workspaceId, key: { in: keys }, status: "ACTIVE", activeVersion: { not: null } },
    select: { id: true, activeVersion: true },
  });
  if (widgets.length === 0) return [];
  const rows = await db.widgetVersion.findMany({
    where: {
      workspaceId,
      publishedAt: { not: null },
      OR: widgets.map(({ id, activeVersion }) => ({ widgetId: id, version: activeVersion! })),
    },
  });
  return loadedWidgets(rows);
}

export type CurrentLibraryWidget = {
  widget: RegisteredWidget;
  // Fiche du widget : ce que montre la bibliothèque, à jour même si la version active est plus ancienne.
  card: { name: string; summary: string; category: string; icon: string };
  status: "active" | "disabled";
};

// Version active de chaque widget de l'espace, pour les éditeurs et l'aperçu d'un brouillon, triée par
// nom. Lecture seule : c'est la publication qui verrouille et tranche (activeLibraryWidgets).
export async function currentLibraryWidgets(db: Db, workspaceId: string, options: { includeDisabled?: boolean } = {}): Promise<CurrentLibraryWidget[]> {
  const widgets = await db.widget.findMany({
    where: { workspaceId, activeVersion: { not: null }, ...(options.includeDisabled ? {} : { status: "ACTIVE" as const }) },
    orderBy: [{ name: "asc" }, { key: "asc" }],
    select: { id: true, name: true, summary: true, category: true, icon: true, status: true, activeVersion: true },
  });
  if (widgets.length === 0) return [];
  const rows = await db.widgetVersion.findMany({
    where: {
      workspaceId,
      publishedAt: { not: null },
      OR: widgets.map(({ id, activeVersion }) => ({ widgetId: id, version: activeVersion! })),
    },
  });
  return widgets.flatMap(({ id, status, activeVersion, name, summary, category, icon }) => {
    const row = rows.find((candidate) => candidate.widgetId === id && candidate.version === activeVersion);
    const version = row && readWidgetVersion(row);
    if (!version) return [];
    return [{ widget: toLibraryWidget(version), card: { name, summary, category, icon }, status: status === "ACTIVE" ? ("active" as const) : ("disabled" as const) }];
  });
}

// Version à servir dans un cadre. Un brouillon n'est rendu que si l'appelant l'autorise (route de
// l'administration, après contrôle du rôle).
export async function widgetVersionForFrame(db: Db, workspaceId: string, versionId: string, allowDraft: boolean): Promise<LoadedWidgetVersion | null> {
  const row = await db.widgetVersion.findFirst({
    where: { id: versionId, workspaceId, ...(allowDraft ? {} : { publishedAt: { not: null } }) },
  });
  return row ? readWidgetVersion(row) : null;
}
