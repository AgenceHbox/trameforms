// Form.io range un nombre de lignes dans `rows` sur un « Texte long » (textarea), alors qu'un tableau y
// range ses cellules. Un parcours qui prend ce nombre pour une liste fait planter l'éditeur entier dès
// l'ouverture de la page qui contient le champ (constaté sur le formulaire de contact Exemple).

import { describe, expect, it } from "vitest";
import { withUploadUrls } from "../../app/f/[slug]/upload-service";
import type { FormioSchema } from "../jotform/import";
import { fileComponents } from "../uploads";
import { exhaustedWidgets } from "./library-palette";
import { forEachComponent } from "./pinning";

const schema = {
  display: "wizard",
  components: [
    {
      key: "page1",
      type: "panel",
      components: [
        { key: "message", type: "textarea", rows: 3 },
        { key: "tableau", type: "table", rows: [[{ components: [{ key: "cv", type: "file" }] }]] },
      ],
    },
  ],
} as unknown as FormioSchema;

describe("« Texte long » : rows est un nombre", () => {
  it("parcourt les champs et les cellules de tableau", () => {
    const keys: string[] = [];
    forEachComponent(schema.components, (component) => keys.push(component.key));
    expect(keys).toEqual(["page1", "message", "tableau", "cv"]);
  });

  it("calcule la palette de l'éditeur", () => {
    expect(() => exhaustedWidgets(schema, [])).not.toThrow();
  });

  it("trouve les champs fichier, côté serveur et côté page publique", () => {
    expect(fileComponents(schema).map(({ key }) => key)).toEqual(["cv"]);
    expect(JSON.stringify(withUploadUrls(schema, "zztest"))).toContain("/api/uploads?form=zztest&field=cv");
  });
});
