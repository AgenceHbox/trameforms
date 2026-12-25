import { describe, expect, it } from "vitest";
import {
  buildScreens,
  FALLBACK_TITLE,
  groupName,
  isAskable,
  nextIndex,
  plainText,
  positionOf,
  previousIndex,
  progressText,
  REVIEW_PROGRESS,
  screenStyle,
  screenTitle,
  type MonoComponent,
  type MonoInstance,
} from "./question-mode";

const field = (id: string, component: MonoComponent = {}, visible = true): MonoInstance => ({
  id,
  visible,
  component: { type: "textfield", key: id, label: `Libellé ${id}`, input: true, ...component },
});
const container = (id: string, type: string, title: string | null, components: MonoInstance[], visible = true): MonoInstance => ({
  id,
  visible,
  component: { type, key: id, title: title ?? undefined, legend: title ?? undefined, input: false },
  components,
});
const text = (id: string): MonoInstance => ({ id, component: { type: "content", key: id, input: false } });

// Wizard rendu en display « form » : deux étapes nommées, des widgets, un bouton d'envoi.
const wizardTree = (): MonoInstance[] => [
  container("p1", "panel", "Vos coordonnées", [
    text("intro"),
    field("nom", { validate: { required: true } }),
    field("email", { type: "email", validate: { required: true } }),
    field("telephone", { type: "phoneNumber" }),
  ]),
  container("p2", "panel", "Page 2", [
    field("adresse", { type: "adresse__1_0_0", validate: { required: true } }),
    field("carte", { type: "carte__1_0_0" }),
    field("piece", { type: "file" }),
    field("signature", { type: "signatureDessin__1_0_0", validate: { required: true } }),
    text("mentions"),
  ]),
  field("submit", { type: "button", action: "submit", input: true } as MonoComponent),
];

describe("buildScreens", () => {
  it("une question par écran, étapes aplaties, widgets chacun sur leur écran", () => {
    const model = buildScreens(wizardTree());
    expect(model.screens.map((s) => s.key)).toEqual(["nom", "email", "telephone", "adresse", "carte", "piece", "signature"]);
    expect(model.containers).toEqual(["p1", "p2"]);
    expect(model.extras).toEqual(["submit"]);
  });

  it("le texte accompagne la question suivante, ou la dernière de son conteneur", () => {
    const { screens } = buildScreens(wizardTree());
    expect(screens[0].roots.map((r) => r.id)).toEqual(["intro", "nom"]);
    expect(screens[6].roots.map((r) => r.id)).toEqual(["signature", "mentions"]);
  });

  it("nomme l'étape d'après le conteneur, sauf titre par défaut", () => {
    const { screens } = buildScreens(wizardTree());
    expect(screens[0].group).toBe("Vos coordonnées");
    expect(screens[3].group).toBeNull();
    expect(screens[3].containers).toEqual(["p2"]);
  });

  it("garde un groupe (colonnes, conteneur) comme une seule question", () => {
    const columns: MonoInstance = { id: "cols", component: { type: "columns", key: "cols", input: false }, components: [field("prenom"), field("nomFamille")] };
    const { screens } = buildScreens([columns, field("ville")]);
    expect(screens.map((s) => s.key)).toEqual(["cols", "ville"]);
  });

  it("prend le titre du conteneur le plus proche, panneau imbriqué compris", () => {
    const tree = [container("p", "panel", "Inscription", [container("f", "fieldset", "Hébergement", [field("nuits")]), field("repas")])];
    const { screens } = buildScreens(tree);
    expect(screens.map((s) => [s.key, s.group])).toEqual([
      ["nuits", "Hébergement"],
      ["repas", "Inscription"],
    ]);
    expect(screens[0].containers).toEqual(["p", "f"]);
  });

  it("ignore les champs cachés et rend un écran de texte si aucune question", () => {
    const { screens } = buildScreens([{ id: "h", component: { type: "hidden", key: "h" } }, text("seul")]);
    expect(screens).toHaveLength(1);
    expect(screens[0].question).toBeNull();
  });
});

describe("navigation : conditions et écran d'envoi", () => {
  it("saute les questions masquées, y compris par la condition d'un conteneur", () => {
    const tree = [
      field("a"),
      field("b", {}, false),
      container("p", "panel", "Option", [field("c", {}, false)], false),
      field("d"),
    ];
    const { screens } = buildScreens(tree);
    expect(screens.map(isAskable)).toEqual([true, false, false, true]);
    expect(nextIndex(screens, -1)).toBe(0);
    expect(nextIndex(screens, 0)).toBe(3);
    expect(nextIndex(screens, 3)).toBeNull();
    expect(previousIndex(screens, screens.length)).toBe(3);
    expect(previousIndex(screens, 3)).toBe(0);
    expect(previousIndex(screens, 0)).toBeNull();
  });

  it("compte l'écran d'envoi dans le total, comme le prototype", () => {
    const { screens } = buildScreens([field("a"), field("b", {}, false), field("c")]);
    expect(positionOf(screens, 0)).toEqual({ position: 1, total: 3 });
    expect(positionOf(screens, 2)).toEqual({ position: 2, total: 3 });
    expect(positionOf(screens, "review")).toEqual({ position: 3, total: 3 });
  });

  it("libellés de progression", () => {
    expect(progressText(5, 9, "Votre inscription")).toBe("Question 5 sur 9 · Votre inscription");
    expect(progressText(1, 4, null)).toBe("Question 1 sur 4");
    expect(REVIEW_PROGRESS).toBe("Dernière étape · Vérifiez et envoyez");
  });
});

describe("screenTitle", () => {
  const screenOf = (instance: MonoInstance, group: string | null = null) => ({ ...buildScreens([instance]).screens[0], group });

  it("reprend le libellé et ajoute « (facultatif) » en toutes lettres", () => {
    expect(screenTitle(screenOf(field("x", { label: "Votre nom", validate: { required: true } })))).toEqual({ text: "Votre nom", fromLabel: true });
    expect(screenTitle(screenOf(field("x", { label: "Téléphone" })))).toEqual({ text: "Téléphone (facultatif)", fromLabel: true });
    expect(screenTitle(screenOf(field("x", { label: "Commentaire (facultatif)" }))).text).toBe("Commentaire (facultatif)");
  });

  it("texte brut depuis un libellé HTML importé", () => {
    expect(screenTitle(screenOf(field("x", { label: "<b>Nom</b> &amp; pr&eacute;nom", validate: { required: true } }))).text).toBe("Nom & prénom");
    expect(plainText("Caf&#233; &#x2014; <i>bar</i>")).toBe("Café — bar");
    expect(plainText("&Eacute;tape &inconnue;")).toBe("Étape &inconnue;");
  });

  it("groupes : pas de « (facultatif) » global ; libellé masqué conservé masqué", () => {
    const group = { id: "g", component: { type: "container", key: "g", label: "Nom et prénom", hideLabel: true, input: true }, components: [field("p")] };
    expect(screenTitle(screenOf(group))).toEqual({ text: "Nom et prénom", fromLabel: false });
  });

  it("composant sans libellé de question : nom de l'étape, sinon titre générique", () => {
    const cols: MonoInstance = { id: "c", component: { type: "columns", key: "c", label: "Columns", input: false }, components: [] };
    expect(screenTitle(screenOf(cols, "Vos coordonnées")).text).toBe("Vos coordonnées");
    expect(screenTitle(screenOf(field("ok", { type: "checkbox", label: "J'accepte" }))).text).toBe(FALLBACK_TITLE);
  });

  it("groupName écarte les titres par défaut", () => {
    for (const t of ["Panel", "Page 3", "Saut de page", "", "  "]) expect(groupName(t)).toBeNull();
    expect(groupName("Votre <b>séjour</b>")).toBe("Votre séjour");
  });
});

describe("screenStyle", () => {
  it("masque les autres écrans, les conteneurs étrangers et les boutons ; libellé visuellement masqué", () => {
    const model = buildScreens(wizardTree());
    const css = screenStyle(model, 3); // adresse, dans p2
    const hidden = css.split("{display:none!important}")[0];
    for (const id of ["intro", "nom", "email", "telephone", "carte", "piece", "signature", "mentions", "p1", "submit"]) {
      expect(hidden).toContain(`[id="${id}"]`);
    }
    for (const id of ["adresse", "p2"]) expect(hidden).not.toContain(`[id="${id}"]`);
    expect(css).toContain('[id="adresse"]>label[ref="label"]{position:absolute!important');
  });

  it("écran d'envoi : toutes les questions masquées", () => {
    const model = buildScreens(wizardTree());
    const css = screenStyle(model, "review");
    for (const id of ["nom", "signature", "p1", "p2", "submit"]) expect(css).toContain(`[id="${id}"]`);
    expect(css).not.toContain('label[ref="label"]');
  });

  it("échappe les identifiants", () => {
    const model = buildScreens([field('a"b'), field("c")]);
    expect(screenStyle(model, 1)).toContain('[id="a\\"b"]');
  });
});
