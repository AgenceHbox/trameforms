// Script de redimensionnement du plugin, exécuté dans une fausse fenêtre, et contrat avec le serveur.
// Sans dépendance : node --test apps/wordpress/tests/embed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const script = read("../trameforms/assets/embed.js");
const validation = read("../trameforms/includes/validation.php");

function page(...addresses) {
  const frames = addresses.map((src) => ({ src, style: { height: "600px" }, contentWindow: {} }));
  let listener;
  vm.runInNewContext(script, {
    URL,
    window: { addEventListener: (type, callback) => { if (type === "message") listener = callback; } },
    document: { querySelectorAll: () => frames },
  });
  return { frames, send: (event) => listener(event) };
}

const ORIGIN = "https://forms.example.com";
const resize = (height) => ({ type: "trameforms:resize", height });

test("ajuste le cadre émetteur, et lui seul", () => {
  const { frames, send } = page(`${ORIGIN}/embed/a`, `${ORIGIN}/embed/b`);
  send({ origin: ORIGIN, source: frames[1].contentWindow, data: resize(812.2) });
  assert.equal(frames[0].style.height, "600px");
  assert.equal(frames[1].style.height, "813px");
});

test("ignore une autre origine ou une autre fenêtre", () => {
  const { frames, send } = page(`${ORIGIN}/embed/a`);
  send({ origin: "https://evil.example", source: frames[0].contentWindow, data: resize(900) });
  send({ origin: ORIGIN, source: {}, data: resize(900) });
  send({ origin: ORIGIN, source: null, data: resize(900) });
  assert.equal(frames[0].style.height, "600px");
});

test("ignore un message étranger ou une hauteur aberrante", () => {
  const { frames, send } = page(`${ORIGIN}/embed/a`);
  const source = frames[0].contentWindow;
  for (const data of [null, "texte", { type: "autre", height: 900 }, resize(0), resize(-5), resize("x"), resize(20001), resize(Infinity)]) {
    send({ origin: ORIGIN, source, data });
  }
  assert.equal(frames[0].style.height, "600px");
});

test("contrat : mêmes type de message, plafond et règle d'identifiant que le serveur", () => {
  const resizer = read("../../../src/app/embed/[slug]/resizer.ts");
  const type = resizer.match(/RESIZE_MESSAGE_TYPE = "([^"]+)"/)[1];
  const max = Number(resizer.match(/RESIZE_MAX_HEIGHT = ([\d_]+)/)[1].replaceAll("_", ""));
  assert.ok(script.includes(`MESSAGE_TYPE = '${type}'`));
  assert.ok(script.includes(`MAX_HEIGHT = ${max};`));

  const slugPattern = read("../../../src/lib/form-slug.ts").match(/FORM_SLUG_PATTERN = (\/.+\/);/)[1];
  assert.ok(validation.includes(`'${slugPattern}D'`));
});
