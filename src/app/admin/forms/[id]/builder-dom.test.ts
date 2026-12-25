import { describe, expect, it } from "vitest";
import { editorText, editorValue, installPlainEditors, PLAIN_EDITORS } from "./builder-dom";

// Ce que TextArea.js 5.6.1 et sa classe mère font d'une zone sans éditeur, réduit à la donnée et au texte affiché.
class Field {
  shown = "";
  constructor(
    public component: Record<string, unknown>,
    public options: object,
    public data: { value?: unknown },
  ) {}
  get dataValue() {
    return this.data.value;
  }
  setValue(value: unknown) {
    this.data.value = this.normalizeValue(value ?? this.getValue());
    this.setValueAt(0, this.data.value);
  }
  setValueAt(_index: number, value: unknown) {
    this.shown = String(value);
  }
  normalizeValue(value: unknown): unknown {
    return value;
  }
  getValue(): unknown {
    return this.shown;
  }
}
class TextArea extends Field {
  init() {}
  renderElement(value: unknown) {
    return `<textarea>${value}</textarea>`;
  }
  setValue(value: unknown) {
    super.setValue(this.component.as === "json" ? JSON.stringify(value) : value);
  }
  normalizeValue(value: unknown) {
    return this.component.as === "json" ? value : String(value);
  }
}
installPlainEditors(TextArea);
installPlainEditors(TextArea);

const area = (as: string, data: { value?: unknown }, options: object = { ...PLAIN_EDITORS }) => {
  const created = new TextArea({ editor: "ace", wysiwyg: { minLines: 3 }, as }, options, data);
  created.init();
  return created;
};

describe("zones de texte de la fenêtre de réglages", () => {
  it("n'attend pas l'éditeur du CDN de Form.io, bloqué par la politique de sécurité", () => {
    expect(area("html", {}).component).toMatchObject({ editor: "", wysiwyg: false });
  });

  it("laisse les zones de texte du formulaire telles que réglées", () => {
    const untouched = area("json", {}, {});
    expect(untouched.component.editor).toBe("ace");
    untouched.setValue({ a: 1 });
    expect(untouched.data.value).toBe('{"a":1}');
  });

  it.each([[""], [{}], [{ "==": [{ var: "data.pays" }, "fr"] }], ["value = data.a + 1"], [[1, 2]]])(
    "ne change pas la valeur %j partagée par la zone de code et la zone JSON",
    (value) => {
      const data = { value: value as unknown };
      const zones = [area("javascript", data), area("json", data)];
      for (let pass = 0; pass < 3; pass += 1) {
        for (const zone of zones) zone.setValue(data.value);
        for (const zone of zones) zone.setValue(undefined);
      }
      expect(data.value).toEqual(value);
    },
  );

  it("montre et relit du JSON lisible", () => {
    expect(editorText({ a: 1 }, true)).toBe('{\n  "a": 1\n}');
    expect(editorText(undefined, true)).toBe("");
    expect(editorValue('{"a": 1}', true, "")).toEqual({ a: 1 });
    expect(editorValue('{"a": ', true, "")).toBe('{"a": ');
    expect(editorValue("true", true, "")).toBe("true");
  });

  it("dessine la zone avec le texte de la valeur, jamais « [object Object] »", () => {
    expect(area("json", {}).renderElement({})).toBe("<textarea>{}</textarea>");
    expect(area("javascript", {}).renderElement({ a: 1 })).toBe("<textarea></textarea>");
  });

  it("laisse vider une zone", () => {
    expect(editorValue("", true, { a: 1 })).toBe("");
    expect(editorValue("", false, "value = 1")).toBe("");
  });
});
