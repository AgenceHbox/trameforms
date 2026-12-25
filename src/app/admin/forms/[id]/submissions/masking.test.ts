import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Écran de la réponse et liste : mot de passe, signature, champ masqué ou protégé jamais dans le HTML,
// à aucun niveau. Session et base simulées ; la règle de masquage et le rendu sont les vrais.
const tenantDb = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant/db", () => ({ tenantDb }));
vi.mock("@/lib/tenant/context", () => ({ adminTenantContext: () => ({ workspaceId: "ws-zztest" }) }));
vi.mock("@/lib/admin-dal", () => ({ requireAdmin: async () => ({ workspaceId: "ws-zztest", role: "ADMIN" }) }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("../../../shell", () => ({ default: ({ children }: { children: unknown }) => children }));
vi.mock("./[submissionId]/RetryDelivery", () => ({ default: () => null }));

const { default: SubmissionPage } = await import("./[submissionId]/page");
const { default: SubmissionsPage } = await import("./page");

const SECRET = "ZZTEST-secret";

const schema = {
  components: [
    { key: "nom", type: "textfield", label: "Nom" },
    { key: "motdepasse", type: "password", label: "Mot de passe" },
    { key: "paraphe", type: "signature", label: "Signature" },
    { key: "source", type: "hidden" },
    { key: "marge", type: "textfield", protected: true },
    { key: "interne", type: "panel", hidden: true, components: [{ key: "note", type: "textfield" }] },
    { key: "piece", type: "file", hidden: true },
    { key: "cv", type: "file", label: "CV" },
    { key: "lignes", type: "datagrid", components: [{ key: "ville", type: "textfield" }, { key: "code", type: "password" }] },
    { key: "compte", type: "container", components: [{ key: "login", type: "textfield", label: "Login" }, { key: "cle", type: "textfield", protected: true }] },
  ],
};

const data = {
  nom: "Durand",
  motdepasse: SECRET,
  paraphe: `data:image/png;base64,${SECRET}`,
  source: SECRET,
  marge: SECRET,
  note: SECRET,
  piece: [{ originalName: `${SECRET}.pdf` }],
  lignes: [{ ville: "Lyon", code: SECRET }],
  compte: { login: "hdurand", cle: SECRET },
};

const attachment = (fieldKey: string, fileName: string) => ({ id: fieldKey, fieldKey, fileName, mimeType: "application/pdf", sizeBytes: 2048, storageKey: `cle-${fieldKey}` });

const submission = {
  id: "sub-zztest",
  formId: "form-zztest",
  formVersionId: "v1",
  externalId: null,
  idempotencyKey: "idem-zztest",
  createdAt: new Date("2026-12-18T09:26:00Z"),
  data,
  deliveries: [],
};

const baseSimulee = (client: object) => tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: object) => unknown) => fn(client));
const html = (page: unknown) => renderToStaticMarkup(page as ReactElement);

beforeEach(() => {
  tenantDb.mockReset();
});

describe("écran de la réponse", () => {
  const rendu = async (formVersion: object, attachments: object[] = []) => {
    baseSimulee({
      submission: {
        findUnique: async () => ({ ...submission, form: { title: "ZZTEST", slug: "zztest", legacyFormId: null }, formVersion, attachments }),
      },
    });
    const props = { params: Promise.resolve({ id: "form-zztest", submissionId: "sub-zztest" }) };
    return html(await SubmissionPage(props as unknown as Parameters<typeof SubmissionPage>[0]));
  };

  it("aucune valeur sensible ; le reste de la grille et du conteneur demeure lisible", async () => {
    const page = await rendu({ version: 1, schema }, [attachment("piece", `${SECRET}.pdf`), attachment("cv", "cv-zztest.pdf")]);
    expect(page).not.toContain(SECRET);
    for (const visible of ["Durand", "Lyon", "hdurand", "cv-zztest.pdf"]) expect(page).toContain(visible);
    for (const key of ["motdepasse", "paraphe", "source", "marge", "note", "piece"]) expect(page).not.toContain(`>${key}<`);
    expect(page).toContain("ne sont pas affichés");
  });

  it("formulaire sans champ sensible : tout est affiché, sans mention de masquage", async () => {
    const page = await rendu({ version: 1, schema: { components: [{ key: "nom", type: "textfield" }] } });
    expect(page).toContain("Durand");
    expect(page).not.toContain("ne sont pas affichés");
  });
});

describe("liste des réponses", () => {
  it("champ sensible dans la version répondue, colonne ordinaire dans la suivante : masqué", async () => {
    const v2 = { components: ["nom", "motdepasse", "lignes"].map((key) => ({ key, type: "textfield", label: key })) };
    baseSimulee({
      form: { findUnique: async () => ({ id: "form-zztest", title: "ZZTEST", slug: "zztest", versions: [{ id: "v2", schema: v2 }, { id: "v1", schema }] }) },
      submission: { count: async () => 1, findMany: async () => [{ ...submission, _count: { attachments: 0 } }] },
    });
    const props = { params: Promise.resolve({ id: "form-zztest" }), searchParams: Promise.resolve({}) };
    const page = html(await SubmissionsPage(props as unknown as Parameters<typeof SubmissionsPage>[0]));
    expect(page).not.toContain(SECRET);
    expect(page).toContain("<td>Durand</td><td>—</td><td>Lyon</td>");
  });
});
