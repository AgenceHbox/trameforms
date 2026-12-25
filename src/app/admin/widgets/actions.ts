"use server";

// Actions de l'éditeur de widgets. Le droit d'écriture (propriétaire et administrateur) et tous les
// contrôles sont dans les fonctions serveur (library-commands.ts), qui travaillent dans l'espace de la
// session. Session expirée ou refus : un message, jamais une redirection, pour garder la saisie en cours.

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/admin-dal";
import { adminPath } from "@/lib/admin-path";
import { adminTenantContext } from "@/lib/tenant/context";
import type { TenantContext } from "@/lib/tenant/types";
import {
  activateWidgetVersion,
  createWidget,
  disableWidget,
  saveWidgetDraft,
  WidgetCommandError,
  type WidgetInput,
} from "@/lib/widgets/library-commands";
import { loadWidgetView, nextVersionInput, type WidgetView } from "./editor-view";
import { T } from "./messages";

export type WidgetActionResult = { ok: true; view: WidgetView } | { ok: false; error: string };

async function run(workspaceSlug: string | undefined, key: unknown, command: (ctx: TenantContext, key: string) => Promise<unknown>): Promise<WidgetActionResult> {
  const session = await getSession(workspaceSlug);
  if (!session) return { ok: false, error: T.sessionExpired };
  const ctx = adminTenantContext(session);
  const name = String(key).trim();
  try {
    await command(ctx, name);
    revalidatePath(adminPath(workspaceSlug, "/widgets"), "layout");
    return { ok: true, view: await loadWidgetView(ctx, name) };
  } catch (error) {
    if (error instanceof WidgetCommandError) return { ok: false, error: error.message };
    throw error;
  }
}

// Le navigateur peut envoyer n'importe quoi : les champs sont contrôlés un par un par les fonctions
// serveur, il ne reste ici qu'à écarter ce qui n'est pas un objet et ce que l'éditeur n'envoie jamais.
function clean(input: WidgetInput): WidgetInput {
  const { name, summary, description, category, icon, author, demoUrl, videoUrl, screenshot, accessible, definition, source } = Object(input) as WidgetInput;
  return { name, summary, description, category, icon, author, demoUrl, videoUrl, screenshot, accessible, definition, source };
}

export async function createWidgetDraft(workspaceSlug: string | undefined, key: string, input: WidgetInput): Promise<WidgetActionResult> {
  return run(workspaceSlug, key, (ctx, name) => createWidget(ctx, { ...clean(input), key: name }));
}

// `expected` : révision affichée (WidgetView) ; si la fiche ou le brouillon a changé ailleurs, rien n'est écrasé.
export async function saveWidget(workspaceSlug: string | undefined, key: string, input: WidgetInput, expected: string): Promise<WidgetActionResult> {
  return run(workspaceSlug, key, (ctx, name) => saveWidgetDraft(ctx, name, clean(input), String(expected)));
}

export async function activateWidget(workspaceSlug: string | undefined, key: string, version: string, expected: string): Promise<WidgetActionResult> {
  return run(workspaceSlug, key, (ctx, name) => activateWidgetVersion(ctx, name, String(version), String(expected)));
}

export async function deactivateWidget(workspaceSlug: string | undefined, key: string): Promise<WidgetActionResult> {
  return run(workspaceSlug, key, disableWidget);
}

// Ouvre un brouillon à partir de la version active ; s'il y en a déjà un, il est rendu tel quel.
export async function startWidgetVersion(workspaceSlug: string | undefined, key: string): Promise<WidgetActionResult> {
  return run(workspaceSlug, key, async (ctx, name) => {
    const next = await nextVersionInput(ctx, name);
    if (next) await saveWidgetDraft(ctx, name, next.input, next.revision);
  });
}
