import type { NextRequest } from "next/server";
import { assertNoNewCode, createFormWithDraft } from "@/lib/form-commands";
import { authenticateApiKey } from "@/lib/tenant/api-auth";
import { tenantDb } from "@/lib/tenant/db";
import { apiJson, parseLimit, parsePage, type Pagination } from "../lib";
import { managedForm, publicFormListItem } from "../serialize";
import { apiError, apiWrite, requiredText, textField } from "../write";

// Formulaires de l'espace désigné par la clé (ADR 0001 §7) : liste et création.
export const dynamic = "force-dynamic";

// États au choix (`?status=`). Hors « published » (le défaut), la liste montre des formulaires qui ne
// sont pas publics : elle exige `forms:write`, une clé de lecture n'y gagne rien.
const STATUS_FILTERS = {
  published: { status: "PUBLISHED" },
  draft: { status: "DRAFT" },
  archived: { status: "ARCHIVED" },
  all: {},
} as const;

export async function GET(req: NextRequest) {
  const filter = req.nextUrl.searchParams.get("status") ?? "published";
  const managed = filter !== "published";
  const auth = await authenticateApiKey(req.headers, { requiredScope: managed ? "forms:write" : "forms:read" });
  if (!auth.ok) return apiJson({ error: auth.error }, auth.status);
  if (!Object.hasOwn(STATUS_FILTERS, filter)) {
    return apiError("invalid_field", `« status » doit valoir ${Object.keys(STATUS_FILTERS).join(", ")}.`, 400);
  }
  const where = STATUS_FILTERS[filter as keyof typeof STATUS_FILTERS];

  const page = parsePage(req.nextUrl.searchParams.get("page"));
  const limit = parseLimit(req.nextUrl.searchParams.get("limit"));

  const { forms, total } = await tenantDb(auth.ctx, async (db) => {
    const [forms, total] = await Promise.all([
      db.form.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: { slug: true, title: true, status: true, updatedAt: true },
      }),
      db.form.count({ where }),
    ]);
    return { forms, total };
  });

  const pagination: Pagination = { page, limit, total, hasMore: page * limit < total };
  return apiJson({ data: forms.map(managed ? managedForm : publicFormListItem), pagination });
}

// Crée un formulaire en brouillon, jamais en ligne. `schema` est facultatif (formulaire vide sinon).
export async function POST(req: NextRequest) {
  return apiWrite(req, { scope: "forms:write", fields: ["title", "slug", "schema"] }, async ({ auth, db, body, audit }) => {
    const title = requiredText(body, "title");
    const slug = textField(body, "slug");
    const schema = body.schema ?? undefined;
    if (schema !== undefined) assertNoNewCode(schema);
    const { form, draft } = await createFormWithDraft(db, auth.ctx, { title, slug, schema });
    await audit("form.create", form.id);
    return apiJson({ data: { ...managedForm(form), draft: { id: draft.id, version: draft.version, schema: draft.schema } } }, 201);
  });
}
