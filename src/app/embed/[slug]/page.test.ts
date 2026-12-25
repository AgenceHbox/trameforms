import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EmbedPage from "./page";

// La route d'intégration applique la même fermeture que la page hébergée : un formulaire fermé
// n'affiche que son message, jamais les champs (l'envoi serait refusé en 410). La lecture en base et
// le renderer sont simulés ; la règle de fermeture et le message sont les vrais.
const mocks = vi.hoisted(() => ({ loadPublicForm: vi.fn() }));

vi.mock("@/lib/public-form", () => ({ loadPublicForm: mocks.loadPublicForm, publicFormTitle: vi.fn() }));
vi.mock("@/lib/theme", () => ({ themeStyle: () => ({}) }));
vi.mock("../../f/[slug]/FormRenderer", () => ({ default: () => createElement("div", { id: "zztest-renderer" }) }));
vi.mock("./EmbedResizer", () => ({ default: () => createElement("i", { id: "zztest-resizer" }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("404");
  },
}));

const reglages = { closeAt: null, maxSubmissions: null, closedMessage: null, closedContact: null };

function formulaire(form: object = {}, submissions = 0, errors: string[] = []) {
  return {
    form: { ...reglages, thankYouMessage: null, thankYouDelay: null, ...form, _count: { submissions } },
    theme: {},
    schema: { components: [] },
    notice: {},
    confirmationEmail: null,
    errors,
  };
}

async function rendu() {
  const page = await EmbedPage({ params: Promise.resolve({ slug: "contact" }), searchParams: Promise.resolve({}) });
  return renderToStaticMarkup(page as ReactElement);
}

beforeEach(() => mocks.loadPublicForm.mockReset());

describe("/embed/[slug] — fermeture", () => {
  it("formulaire ouvert : le formulaire est rendu, sans message de fermeture", async () => {
    mocks.loadPublicForm.mockResolvedValue(formulaire({ closeAt: new Date(Date.now() + 3_600_000), maxSubmissions: 5 }, 4));
    const html = await rendu();
    expect(html).toContain("zztest-renderer");
    expect(html).not.toContain("Formulaire fermé");
  });

  it("date passée : le message et le contact remplacent le formulaire", async () => {
    mocks.loadPublicForm.mockResolvedValue(
      formulaire({ closeAt: new Date(Date.now() - 1000), closedMessage: "Inscriptions closes.", closedContact: "zztest@example.com" }),
    );
    const html = await rendu();
    expect(html).toContain("Inscriptions closes.");
    expect(html).toContain("zztest@example.com");
    expect(html).not.toContain("zztest-renderer");
    // Le cadre de la page hôte continue de suivre la hauteur du contenu.
    expect(html).toContain("zztest-resizer");
  });

  it("quota atteint : message par défaut à la place du formulaire", async () => {
    mocks.loadPublicForm.mockResolvedValue(formulaire({ maxSubmissions: 5 }, 5));
    const html = await rendu();
    expect(html).toContain("Ce formulaire est fermé.");
    expect(html).not.toContain("zztest-renderer");
  });

  it("la fermeture passe avant une erreur de widget, comme sur la page hébergée", async () => {
    mocks.loadPublicForm.mockResolvedValue(formulaire({ maxSubmissions: 1 }, 1, ["widget absent"]));
    const html = await rendu();
    expect(html).toContain("Formulaire fermé");
    expect(html).not.toContain("momentanément indisponible");
  });

  it("formulaire introuvable : 404", async () => {
    mocks.loadPublicForm.mockResolvedValue(null);
    await expect(rendu()).rejects.toThrow("404");
  });
});
