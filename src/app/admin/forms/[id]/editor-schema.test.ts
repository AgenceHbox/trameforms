// Helpers purs de l'éditeur (lot 4) : insertion clic-ajouter, déplacement Monter/Descendre,
// filtrage de la palette, comptage des questions. Sans DOM ni Form.io.

import { describe, expect, it } from "vitest";
import {
  componentTypeTitle,
  countFields,
  countPaletteEntries,
  filterPalette,
  findComponentRef,
  insertionPoint,
  moveInsertionIndex,
  withLibraryCards,
  withSubmitButton,
  type PaletteGroupData,
} from "./editor-schema";

describe("widgets", () => {
  it("nomme un widget du dépôt par son libellé, jamais par son type technique", () => {
    expect(componentTypeTitle("carte", { carte: "Carte (point sur une carte)" })).toBe("Carte (point sur une carte)");
    expect(componentTypeTitle("textfield", { carte: "Carte" })).toBe("Texte court");
  });

  it("ne compte pas un widget statique comme une question", () => {
    const widget = { type: "widgetBibliotheque", trameformsWidget: { id: "zztest.logo" } };
    expect(countFields({ components: [{ ...widget, key: "logo", input: false }, { ...widget, key: "points", input: true }] })).toBe(1);
  });

  it("ouvre le groupe de la bibliothèque, reprend la fiche et bloque un widget unique déjà posé", () => {
    const entry = (id: string) => ({ key: `widget:${id}`, type: "widgetBibliotheque", title: "&lt;échappé&gt;" });
    const groups: PaletteGroupData[] = [{ key: "bibliotheque", title: "Bibliothèque", default: false, entries: [entry("zztest.a"), entry("zztest.b")] }];
    const card = (id: string) => ({ id, label: `Widget ${id}`, description: "Compte des points", icon: "calculator" });
    const [group] = withLibraryCards(groups, [card("zztest.a"), card("zztest.b")], ["zztest.b"]);
    expect(group.default).toBe(true);
    expect(group.entries[0]).toMatchObject({ title: "Widget zztest.a", icon: "calculator" });
    expect(group.entries[0].blocked).toBeUndefined();
    expect(group.entries[1].blocked).toBe("Déjà dans le formulaire");
    expect(countPaletteEntries(filterPalette([group], "points"))).toBe(2);
  });
});

const form = {
  components: [
    { type: "textfield", key: "prenom", label: "Prénom", input: true },
    {
      type: "panel",
      key: "bloc",
      label: "Bloc",
      components: [
        { type: "email", key: "courriel", label: "E-mail", input: true },
        { type: "checkbox", key: "consentement", label: "Consentement", input: true },
      ],
    },
    { type: "button", key: "submit", label: "Envoyer", action: "submit" },
  ],
};

describe("findComponentRef", () => {
  it("retrouve un composant racine avec son tableau parent", () => {
    const ref = findComponentRef(form, "prenom");
    expect(ref).not.toBeNull();
    expect(ref!.index).toBe(0);
    expect(ref!.parentArray).toBe(form.components);
  });

  it("retrouve un composant imbriqué dans un panneau", () => {
    const ref = findComponentRef(form, "courriel");
    expect(ref).not.toBeNull();
    expect(ref!.index).toBe(0);
    expect(ref!.parentArray).toBe((form.components[1] as { components: unknown[] }).components);
  });

  it("rend null pour une clé absente", () => {
    expect(findComponentRef(form, "inconnu")).toBeNull();
  });
});

describe("insertionPoint (clic-ajouter)", () => {
  it("sans sélection, insère en fin de formulaire, avant le bouton d'envoi", () => {
    const point = insertionPoint(form, null);
    expect(point.parentArray).toBe(form.components);
    expect(point.index).toBe(2);
    expect(insertionPoint({ components: form.components.slice(0, 2) }, null).index).toBe(2);
  });

  it("le bouton d'envoi sélectionné, insère juste avant lui", () => {
    expect(insertionPoint(form, "submit").index).toBe(2);
  });

  it("avec sélection, insère juste après le composant sélectionné", () => {
    const point = insertionPoint(form, "prenom");
    expect(point.parentArray).toBe(form.components);
    expect(point.index).toBe(1);
  });

  it("avec sélection imbriquée, insère dans le même sous-tableau", () => {
    const point = insertionPoint(form, "courriel");
    expect(point.parentArray).toBe((form.components[1] as { components: unknown[] }).components);
    expect(point.index).toBe(1);
  });

  it("avec une sélection disparue, retombe sur la fin du formulaire", () => {
    const point = insertionPoint(form, "supprime");
    expect(point.parentArray).toBe(form.components);
    expect(point.index).toBe(2);
  });
});

describe("withSubmitButton (formulaire neuf)", () => {
  it("ajoute le bouton « Envoyer » qui manque, sans modifier le schéma reçu", () => {
    const neuf = { display: "form", components: [] };
    expect(withSubmitButton(neuf).components).toEqual([expect.objectContaining({ type: "button", action: "submit", key: "submit", label: "Envoyer" })]);
    expect(neuf.components).toEqual([]);
  });

  it("laisse tel quel un formulaire qui a son bouton, quel que soit son libellé, et un formulaire à étapes", () => {
    const anglais = { components: [{ type: "button", key: "submit", label: "Submit" }] };
    const etapes = { display: "wizard", components: [] };
    expect(withSubmitButton(anglais)).toBe(anglais);
    expect(withSubmitButton(etapes)).toBe(etapes);
  });
});

describe("moveInsertionIndex (Monter/Descendre)", () => {
  it("monter insère avant le précédent", () => {
    const ref = findComponentRef(form, "bloc")!;
    expect(moveInsertionIndex(ref, "up")).toBe(0);
  });

  it("monter sur le premier composant est impossible", () => {
    const ref = findComponentRef(form, "prenom")!;
    expect(moveInsertionIndex(ref, "up")).toBeNull();
  });

  it("descendre insère avant l'élément qui suit le suivant", () => {
    const ref = findComponentRef(form, "prenom")!;
    // [prenom, bloc, submit] : descendre prenom → insérer avant submit (index 2).
    expect(moveInsertionIndex(ref, "down")).toBe(2);
  });

  it("un champ ne descend pas sous le bouton d'envoi", () => {
    expect(moveInsertionIndex(findComponentRef(form, "bloc")!, "down")).toBeNull();
  });

  it("descendre sur le dernier composant est impossible", () => {
    const ref = findComponentRef(form, "submit")!;
    expect(moveInsertionIndex(ref, "down")).toBeNull();
  });

  it("fonctionne dans un sous-tableau (panneau)", () => {
    const ref = findComponentRef(form, "courriel")!;
    expect(moveInsertionIndex(ref, "down")).toBe(2);
    expect(moveInsertionIndex(ref, "up")).toBeNull();
  });
});

describe("countFields", () => {
  it("compte les questions, y compris imbriquées, sans les boutons ni la mise en page", () => {
    expect(countFields(form)).toBe(3);
  });

  it("rend 0 sur un schéma vide ou invalide", () => {
    expect(countFields(null)).toBe(0);
    expect(countFields({})).toBe(0);
    expect(countFields({ components: [] })).toBe(0);
  });
});

describe("filterPalette", () => {
  const groups: PaletteGroupData[] = [
    {
      key: "base",
      title: "Basique",
      default: true,
      entries: [
        { key: "textfield", type: "textfield", title: "Champ texte" },
        { key: "email", type: "email", title: "E-mail" },
      ],
    },
    {
      key: "layout",
      title: "Mise en page",
      default: false,
      entries: [{ key: "panel", type: "panel", title: "Panneau" }],
    },
  ];

  it("sans requête, rend les groupes tels quels", () => {
    expect(filterPalette(groups, "")).toBe(groups);
    expect(filterPalette(groups, "   ")).toBe(groups);
  });

  it("filtre par titre, insensible à la casse", () => {
    const filtered = filterPalette(groups, "MAIL");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].entries.map((entry) => entry.key)).toEqual(["email"]);
  });

  it("filtre par clé de composant", () => {
    const filtered = filterPalette(groups, "textfield");
    expect(filtered[0].entries.map((entry) => entry.key)).toEqual(["textfield"]);
  });

  it("écarte les groupes vides et compte les entrées visibles", () => {
    const filtered = filterPalette(groups, "panneau");
    expect(filtered.map((group) => group.key)).toEqual(["layout"]);
    expect(countPaletteEntries(filtered)).toBe(1);
    expect(filterPalette(groups, "zzz")).toHaveLength(0);
  });
});
