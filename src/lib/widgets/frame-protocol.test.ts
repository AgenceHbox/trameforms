import { describe, expect, it } from "vitest";
import { isBoundedValue, MAX_VALUE_CHARS, MAX_VALUE_NODES, parseWidgetMessage } from "./frame-protocol";

const message = (over: object) => ({ trameforms: 1, ...over });

describe("parseWidgetMessage", () => {
  it("accepte les quatre messages du protocole", () => {
    expect(parseWidgetMessage(message({ type: "ready" }))).toEqual({ type: "ready" });
    expect(parseWidgetMessage(message({ type: "value", value: { a: [1, null, "x"] } }))).toEqual({ type: "value", value: { a: [1, null, "x"] } });
    expect(parseWidgetMessage(message({ type: "submit", value: "x", valid: false }))).toEqual({ type: "submit", value: "x", valid: false });
    expect(parseWidgetMessage(message({ type: "height", height: 120.4 }))).toEqual({ type: "height", height: 121 });
  });

  it.each([
    ["autre chose qu'un objet", "ready"],
    ["un tableau", [1]],
    ["nul", null],
    ["sans marque", { type: "ready" }],
    ["une autre version", { trameforms: 2, type: "ready" }],
    ["un type inconnu", message({ type: "eval", code: "x" })],
    ["un type hérité d'Object", message({ type: "constructor" })],
    ["une clé en trop", message({ type: "ready", extra: 1 })],
    ["une clé manquante", message({ type: "submit", value: "x" })],
    ["un booléen approximatif", message({ type: "submit", value: "x", valid: "true" })],
    ["une hauteur en texte", message({ type: "height", height: "100" })],
    ["une hauteur infinie", message({ type: "height", height: Infinity })],
    ["une valeur trop longue", message({ type: "value", value: "x".repeat(MAX_VALUE_CHARS + 1) })],
  ])("refuse %s", (_name, data) => {
    expect(parseWidgetMessage(data)).toBeNull();
  });

  it("borne la hauteur", () => {
    expect(parseWidgetMessage(message({ type: "height", height: 1e9 }))).toEqual({ type: "height", height: 2000 });
    expect(parseWidgetMessage(message({ type: "height", height: -5 }))).toEqual({ type: "height", height: 20 });
  });
});

describe("isBoundedValue", () => {
  it("refuse ce qui n'est pas du JSON simple, trop gros ou trop profond", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    const deep = { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } };
    for (const value of [undefined, NaN, new Date(), new Map(), () => 1, loop, deep, Array(MAX_VALUE_NODES + 1).fill(0), { ["k".repeat(MAX_VALUE_CHARS + 1)]: 1 }]) {
      expect(isBoundedValue(value)).toBe(false);
    }
    expect(isBoundedValue({ a: [{ b: "c" }], n: 1.5, ok: true, rien: null })).toBe(true);
  });
});
