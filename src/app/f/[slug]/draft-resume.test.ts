import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDraft } from "./draft-resume";

const answer = (status: number, body: unknown) => vi.fn<typeof fetch>(async () => Response.json(body, { status }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("loadDraft", () => {
  it("rend les valeurs enregistrées, jeton échappé dans l'adresse", async () => {
    const fetchMock = answer(200, { data: { widget: 5, nom: "ZZTEST" } });
    vi.stubGlobal("fetch", fetchMock);
    expect(await loadDraft("mon-form", "d1.a/b")).toEqual({ data: { widget: 5, nom: "ZZTEST" }, expired: false });
    expect(fetchMock.mock.calls[0][0]).toBe("/api/forms/mon-form/drafts?token=d1.a%2Fb");
  });

  it("signale un brouillon expiré, sans valeur", async () => {
    vi.stubGlobal("fetch", answer(410, { error: "expiré" }));
    expect(await loadDraft("mon-form", "d1")).toEqual({ data: {}, expired: true });
  });

  it.each([
    ["jeton inconnu", answer(404, { error: "introuvable" })],
    ["données qui ne sont pas un objet", answer(200, { data: ["ZZTEST"] })],
    ["réseau indisponible", vi.fn(async () => Promise.reject(new TypeError("réseau")))],
  ])("n'applique rien : %s", async (_cas, fetchMock) => {
    vi.stubGlobal("fetch", fetchMock);
    expect(await loadDraft("mon-form", "d1")).toEqual({ data: {}, expired: false });
  });
});
