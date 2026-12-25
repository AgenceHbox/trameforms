import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadPublicForm, publicFormTitle } from "./public-form";

// `loadPublicForm` est la lecture publique partagée par la page hébergée (/f/[slug]) et la route
// d'intégration (/embed/[slug]). On remplace la résolution d'espace et l'accès base : on teste la
// construction du résultat et le 404 (formulaire archivé/inexistant), pas PostgreSQL (prouvé sur
// base réelle ailleurs, et par src/lib/tenant/context.test.ts pour la résolution hôte → espace).
const mocks = vi.hoisted(() => {
  // Copie de test de forEachComponent (src/lib/widgets/pinning.ts) : public-form importe
  // mail/settings, qui parcourt le schéma avec cette fonction.
  const DATA_NESTING = new Set(["container", "datagrid", "editgrid", "datamap", "tree", "form", "dynamicWizard"]);
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  const forEachComponent = (
    list: unknown,
    visit: (component: Record<string, unknown>, nested: boolean) => void,
    nested = false,
  ): void => {
    if (!Array.isArray(list)) return;
    for (const component of list) {
      if (!isRecord(component)) continue;
      visit(component, nested);
      const inner = nested || component.tree === true || (typeof component.type === "string" && DATA_NESTING.has(component.type));
      forEachComponent(component.components, visit, inner);
      for (const column of (Array.isArray(component.columns) ? component.columns : []) as Array<{ components?: unknown }>) {
        forEachComponent(column?.components, visit, inner);
      }
      for (const row of (Array.isArray(component.rows) ? component.rows : []) as unknown[]) {
        for (const cell of Array.isArray(row) ? row : []) forEachComponent((cell as { components?: unknown } | null)?.components, visit, inner);
      }
    }
  };
  return {
    getPublishedForm: vi.fn(),
    getPublicTenantContext: vi.fn(),
    requestHost: vi.fn(),
    tenantDb: vi.fn(),
    schemaForRender: vi.fn(),
    pinnedLibraryWidgets: vi.fn(async (): Promise<unknown[]> => []),
    forEachComponent,
  };
});

vi.mock("next/headers", () => ({ headers: async () => ({ get: () => "acme.example" }) }));
vi.mock("@/lib/forms", () => ({ getPublishedForm: mocks.getPublishedForm }));
vi.mock("@/lib/tenant/context", () => ({
  getPublicTenantContext: mocks.getPublicTenantContext,
  requestHost: mocks.requestHost,
}));
vi.mock("@/lib/tenant/db", () => ({ tenantDb: mocks.tenantDb }));
vi.mock("@/lib/widgets/library-store", () => ({ pinnedLibraryWidgets: mocks.pinnedLibraryWidgets }));
vi.mock("@/lib/widgets/pinning", () => ({ schemaForRender: mocks.schemaForRender, forEachComponent: mocks.forEachComponent }));

const ctx = { workspaceId: "ws-acme", mode: "saas", actor: { type: "public" } } as const;
const workspace = { controllerName: "Exemple", privacyNotice: null, privacyPolicyUrl: null };
const dbMock = { workspace: { findUniqueOrThrow: async () => workspace } };

beforeEach(() => {
  mocks.getPublishedForm.mockReset();
  mocks.getPublicTenantContext.mockReset();
  mocks.requestHost.mockReset();
  mocks.tenantDb.mockReset();
  mocks.schemaForRender.mockReset();

  mocks.getPublicTenantContext.mockResolvedValue(ctx);
  mocks.requestHost.mockReturnValue("acme.example");
  mocks.tenantDb.mockImplementation(async (_ctx: unknown, fn: (db: unknown) => Promise<unknown>) => fn(dbMock));
  mocks.schemaForRender.mockReturnValue({ schema: { components: [] }, errors: [] });
});

describe("loadPublicForm", () => {
  it("retourne null pour un formulaire introuvable ou archivé (la route répond 404)", async () => {
    mocks.getPublishedForm.mockResolvedValue(null);
    expect(await loadPublicForm("contact")).toBeNull();
    // Aucune notice ni rendu de schéma pour un formulaire absent.
    expect(mocks.schemaForRender).not.toHaveBeenCalled();
  });

  it("résout l'espace par l'hôte de la requête, exactement comme la page hébergée", async () => {
    mocks.getPublishedForm.mockResolvedValue({ form: { title: "Contact" }, version: { schema: {} } });
    await loadPublicForm("contact");
    expect(mocks.requestHost).toHaveBeenCalledTimes(1);
    expect(mocks.getPublicTenantContext).toHaveBeenCalledWith("acme.example");
  });

  it("retourne le formulaire structuré avec le schéma rendu et la notice de l'espace", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: { title: "Contact" },
      version: { schema: { components: [{ type: "textfield", key: "nom" }] } },
    });
    const result = await loadPublicForm("contact");
    expect(result).not.toBeNull();
    expect(result!.form.title).toBe("Contact");
    expect(result!.tenantCtx).toBe(ctx);
    expect(result!.notice).toEqual(workspace);
    expect(result!.schema).toEqual({ components: [] });
    expect(result!.errors).toEqual([]);
    // Sans réglage e-mail : aucune confirmation mentionnée (art. 13).
    expect(result!.confirmationEmail).toBeNull();
  });

  it("rend le schéma avec les widgets de bibliothèque lus dans l'espace de la requête", async () => {
    const schema = { components: [{ type: "textfield", key: "nom" }] };
    mocks.getPublishedForm.mockResolvedValue({ form: { title: "Contact" }, version: { schema } });
    mocks.pinnedLibraryWidgets.mockResolvedValueOnce(["zztest-widget"]);
    await loadPublicForm("contact");
    expect(mocks.pinnedLibraryWidgets).toHaveBeenLastCalledWith(dbMock, "ws-acme", schema);
    expect(mocks.schemaForRender.mock.lastCall?.[2]).toEqual(["zztest-widget"]);
  });
});

describe("confirmationEmail (mention art. 13 RGPD, V2.1)", () => {
  const zzSchema = {
    components: [
      { key: "nom", type: "textfield", label: "Nom" },
      { key: "email", type: "email", label: "Adresse e-mail" },
    ],
  };
  const zzConfirmation = { fieldKey: "email", subject: "Confirmation — {{formulaire}}", body: "Bonjour {{nom}}" };

  it("confirmation activée : le libellé du champ e-mail désigné est exposé", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: { title: "Contact", emailSettings: { confirmation: zzConfirmation, adminNotification: null } },
      version: { schema: zzSchema },
    });
    const result = await loadPublicForm("contact");
    expect(result!.confirmationEmail).toBe("Adresse e-mail");
  });

  it("repli sur la clé quand le champ n'a pas de libellé", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: { title: "Contact", emailSettings: { confirmation: { ...zzConfirmation, fieldKey: "courriel" }, adminNotification: null } },
      version: { schema: { components: [{ key: "courriel", type: "email" }] } },
    });
    const result = await loadPublicForm("contact");
    expect(result!.confirmationEmail).toBe("courriel");
  });

  it("champ disparu du schéma publié : repli sur la clé du réglage", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: { title: "Contact", emailSettings: { confirmation: zzConfirmation, adminNotification: null } },
      version: { schema: { components: [{ key: "nom", type: "textfield", label: "Nom" }] } },
    });
    const result = await loadPublicForm("contact");
    expect(result!.confirmationEmail).toBe("email");
  });

  it("aucune confirmation (réglage null ou notification admin seule) : null", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: {
        title: "Contact",
        emailSettings: { confirmation: null, adminNotification: { address: "admin@zztest.invalid", subject: "s", body: "b" } },
      },
      version: { schema: zzSchema },
    });
    expect((await loadPublicForm("contact"))!.confirmationEmail).toBeNull();

    mocks.getPublishedForm.mockResolvedValue({ form: { title: "Contact", emailSettings: null }, version: { schema: zzSchema } });
    expect((await loadPublicForm("contact"))!.confirmationEmail).toBeNull();
  });

  it("réglage invalide en base équivaut à aucune confirmation (la mention ne ment jamais)", async () => {
    mocks.getPublishedForm.mockResolvedValue({
      form: { title: "Contact", emailSettings: { confirmation: { fieldKey: "email", subject: "x\r\ny", body: "b" } } },
      version: { schema: zzSchema },
    });
    expect((await loadPublicForm("contact"))!.confirmationEmail).toBeNull();
  });
});

describe("publicFormTitle", () => {
  it("titre du formulaire, « Formulaire » s'il est introuvable", async () => {
    mocks.getPublishedForm.mockResolvedValue(null);
    expect(await publicFormTitle("inconnu")).toBe("Formulaire");

    mocks.getPublishedForm.mockResolvedValue({ form: { title: "Contact Exemple" }, version: {} });
    expect(await publicFormTitle("contact")).toBe("Contact Exemple");
  });
});
