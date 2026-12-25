"use server";

// Actions de la bibliothèque de widgets. Le droit est contrôlé par les fonctions serveur
// (library-commands.ts, library-exchange.ts), qui refusent avec un message : un éditeur qui forge un appel
// lit pourquoi, au lieu d'une page introuvable.

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { adminTenantContext } from "@/lib/tenant/context";
import type { TenantContext } from "@/lib/tenant/types";
import { activateWidgetVersion, deleteWidget, disableWidget, WidgetCommandError } from "@/lib/widgets/library-commands";
import { duplicateWidget, importWidget, inspectWidgetFile, type WidgetFileSummary } from "@/lib/widgets/library-exchange";
import { WidgetFileError } from "@/lib/widgets/widget-file";
import { MAX_WIDGET_FILE_BYTES } from "@/lib/widgets/widget-file-messages";

export type LibraryResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// Les détails d'un refus peuvent citer le fichier : bornés en nombre et en longueur.
function refusal(error: unknown): { ok: false; error: string } {
  if (!(error instanceof WidgetCommandError || error instanceof WidgetFileError)) throw error;
  const base = error.message.slice(0, error.message.length - error.details.join(" ").length).trim();
  const details = error.details.slice(0, 3).map((detail) => (detail.length > 200 ? `${detail.slice(0, 200)}…` : detail));
  return { ok: false, error: [base, ...details].join(" ") };
}

async function run<T extends object>(workspaceSlug: string | undefined, write: boolean, command: (ctx: TenantContext) => Promise<T>): Promise<LibraryResult<T>> {
  const session = await requireAdmin(workspaceSlug);
  try {
    const result = await command(adminTenantContext(session));
    if (write) revalidatePath(adminPath(workspaceSlug, "/widgets"), "layout");
    return { ok: true, ...result };
  } catch (error) {
    return refusal(error);
  }
}

// `expected` : empreinte de la version montrée dans la confirmation ; si elle a changé ailleurs, rien n'est
// activé. Toujours une chaîne : un appel sans empreinte est refusé au lieu de sauter le contrôle.
export async function activateWidgetAction(workspaceSlug: string | undefined, key: string, version: string, expected: string) {
  return run(workspaceSlug, true, (ctx) => activateWidgetVersion(ctx, key, version, String(expected)));
}

export async function disableWidgetAction(workspaceSlug: string | undefined, key: string) {
  return run(workspaceSlug, true, async (ctx) => {
    await disableWidget(ctx, key);
    return {};
  });
}

export async function deleteWidgetAction(workspaceSlug: string | undefined, key: string) {
  return run(workspaceSlug, true, async (ctx) => {
    await deleteWidget(ctx, key);
    return {};
  });
}

export async function duplicateWidgetAction(workspaceSlug: string | undefined, key: string) {
  return run(workspaceSlug, true, (ctx) => duplicateWidget(ctx, key));
}

// Octets du fichier envoyé, refusé avant lecture s'il est trop gros.
async function fileBytes(formData: FormData): Promise<Uint8Array> {
  const file = formData.get("file");
  if (!(file instanceof File)) throw new WidgetFileError("empty");
  if (file.size > MAX_WIDGET_FILE_BYTES) throw new WidgetFileError("too_large");
  return new Uint8Array(await file.arrayBuffer());
}

export async function inspectWidgetFileAction(workspaceSlug: string | undefined, formData: FormData): Promise<LibraryResult<{ file: WidgetFileSummary }>> {
  return run(workspaceSlug, false, async (ctx) => ({ file: await inspectWidgetFile(ctx, await fileBytes(formData)) }));
}

export async function importWidgetAction(workspaceSlug: string | undefined, formData: FormData) {
  return run(workspaceSlug, true, async (ctx) => importWidget(ctx, await fileBytes(formData), String(formData.get("checksum") ?? "")));
}
