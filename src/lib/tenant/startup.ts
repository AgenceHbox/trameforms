// Câblage réel du préalable de fichiers au démarrage en saas (ADR 0001 §6.2.2). La logique pure vit
// dans `src/lib/mode.ts` (dépendances injectées, testable) ; ce module fournit l'accès à la base — ce
// qu'il peut faire car il réside dans `src/lib/tenant/` (le client brut `db` y est autorisé, règle
// ESLint `no-restricted-imports`). Appelé par `src/instrumentation.ts` une fois la configuration saas
// validée ; il n'est atteint qu'une fois `SAAS_AVAILABLE` activé.

import { db } from "@/lib/db";
import { assertSaasUploadsReady } from "../mode";
import { DEFAULT_WORKSPACE_ID } from "./types";

export async function runSaasUploadsStartupCheck(
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  await assertSaasUploadsReady({
    // Aucune pièce FLAT ne doit subsister avant d'ouvrir la résolution par hôte.
    countFlatAttachments: () => db.attachment.count({ where: { storageLayout: "FLAT" } }),
    // Même source que la résolution publique (§5) : la fonction SECURITY DEFINER contourne la RLS et
    // ne renvoie que ce qu'il faut pour décider.
    findDomainByHostname: async (hostname) => {
      const rows = await db.$queryRaw<{ workspaceId: string; verifiedAt: Date | null }[]>`
        SELECT "workspaceId", "verifiedAt" FROM "resolve_workspace_domain"(${hostname})
      `;
      const domain = rows[0];
      return domain ? { workspaceId: domain.workspaceId, verifiedAt: domain.verifiedAt } : null;
    },
    // Après M1, les pièces appartiennent à l'espace `default` (id fixe).
    owningWorkspaceId: DEFAULT_WORKSPACE_ID,
    publicUrl: env.FORMS_PUBLIC_URL ?? null,
  });
}
