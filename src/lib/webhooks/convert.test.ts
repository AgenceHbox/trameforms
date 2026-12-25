import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DEFAULT_WORKSPACE_ID } from "../tenant/types";
import { decryptSecret } from "./crypto";
import { applyConversion, planConversion, type ConvertForm, type ConvertStore } from "./convert";

// Base SIMULÉE en mémoire (aucune DATABASE_URL, aucune base réelle) : elle reproduit la sémantique
// « tout ou rien » d'une transaction en travaillant sur une copie validée au commit.
function fakeStore(initial: { endpoints: { id: string; workspaceId: string; url: string; secretCiphertext: string }[]; forms: Record<string, { webhookUrl: string | null; webhookEndpointId: string | null; workspaceId: string }> }) {
  const state = structuredClone(initial);
  let seq = 0;
  let transactions = 0;
  const store: ConvertStore = {
    async transaction(fn) {
      transactions += 1;
      const draft = structuredClone(state);
      const result = await fn({
        async findEndpointByUrl(workspaceId, url) {
          return draft.endpoints.find((e) => e.workspaceId === workspaceId && e.url === url) ?? null;
        },
        async createEndpoint(data) {
          const id = `ep-${++seq}`;
          draft.endpoints.push({ id, ...data });
          return { id };
        },
        async countFormsOnEndpoint(workspaceId, endpointId) {
          return Object.values(draft.forms).filter((f) => f.workspaceId === workspaceId && f.webhookEndpointId === endpointId).length;
        },
        async updateForm(formId, data) {
          const f = draft.forms[formId];
          // Reproduit la CHECK Form_single_destination.
          if (data.webhookUrl && data.webhookEndpointId) throw new Error("CHECK Form_single_destination");
          draft.forms[formId] = { ...f, ...data };
        },
      });
      state.endpoints = draft.endpoints;
      state.forms = draft.forms;
      return result;
    },
  };
  return { store, state, transactions: () => transactions };
}

const KEY = randomBytes(32).toString("base64");
const URL_ZZ = "https://hooks.example.test/ZZTEST-hook";

function form(over: Partial<ConvertForm> = {}): ConvertForm {
  return {
    id: "f1",
    slug: "ZZTEST-form",
    workspaceId: DEFAULT_WORKSPACE_ID,
    webhookUrl: URL_ZZ,
    webhookEndpointId: null,
    webhookEndpoint: null,
    ...over,
  };
}

describe("planConversion — refus secs", () => {
  it("refuse les deux destinations à la fois", () => {
    const plan = planConversion({ form: form({ webhookEndpointId: "e1", webhookEndpoint: { id: "e1", url: URL_ZZ } }), direction: "forward", mode: "saas" });
    expect(plan).toMatchObject({ ok: false });
  });

  it("refuse l'aller sans URL historique", () => {
    expect(planConversion({ form: form({ webhookUrl: null }), direction: "forward", mode: "self-hosted" })).toMatchObject({ ok: false });
  });

  it("refuse l'aller hors espace default en self-hosted", () => {
    const plan = planConversion({ form: form({ workspaceId: "ws-2" }), direction: "forward", mode: "self-hosted" });
    expect(plan).toMatchObject({ ok: false });
  });

  it("refuse le retour hors espace default (CHECK Form_webhookUrl_default_only)", () => {
    const f = form({ workspaceId: "ws-2", webhookUrl: null, webhookEndpointId: "e1", webhookEndpoint: { id: "e1", url: URL_ZZ } });
    expect(planConversion({ form: f, direction: "reverse", mode: "saas" })).toMatchObject({ ok: false });
  });

  it("refuse le retour sans point de terminaison, ou avec un point introuvable", () => {
    expect(planConversion({ form: form({ webhookUrl: null }), direction: "reverse", mode: "self-hosted" })).toMatchObject({ ok: false });
    expect(planConversion({ form: form({ webhookUrl: null, webhookEndpointId: "e1" }), direction: "reverse", mode: "self-hosted" })).toMatchObject({ ok: false });
  });

  it("accepte l'aller et le retour dans l'espace default", () => {
    expect(planConversion({ form: form(), direction: "forward", mode: "self-hosted" })).toEqual({ ok: true, direction: "forward", url: URL_ZZ });
    const back = form({ webhookUrl: null, webhookEndpointId: "e1", webhookEndpoint: { id: "e1", url: URL_ZZ } });
    expect(planConversion({ form: back, direction: "reverse", mode: "saas" })).toEqual({ ok: true, direction: "reverse", url: URL_ZZ, endpointId: "e1" });
  });
});

describe("applyConversion (base simulée)", () => {
  const base = () => ({
    endpoints: [] as { id: string; workspaceId: string; url: string; secretCiphertext: string }[],
    forms: { f1: { workspaceId: DEFAULT_WORKSPACE_ID, webhookUrl: URL_ZZ as string | null, webhookEndpointId: null as string | null } },
  });

  it("aller : crée le point avec un secret chiffré déchiffrable et bascule le formulaire en une transaction", async () => {
    const { store, state, transactions } = fakeStore(base());
    const f = form();
    const plan = planConversion({ form: f, direction: "forward", mode: "self-hosted" });
    if (!plan.ok) throw new Error("plan refusé");
    const result = await applyConversion(store, f, plan, KEY);

    expect(transactions()).toBe(1);
    expect(result.createdEndpoint).toBe(true);
    expect(state.forms.f1).toMatchObject({ webhookUrl: null, webhookEndpointId: result.endpointId });
    const ep = state.endpoints[0];
    expect(ep.url).toBe(URL_ZZ);
    expect(decryptSecret(ep.secretCiphertext, KEY).length).toBeGreaterThan(20);
    expect(result).not.toHaveProperty("secret");
  });

  it("aller : réutilise un point existant de même URL sans en créer un second", async () => {
    const init = base();
    init.endpoints.push({ id: "ep-existant", workspaceId: DEFAULT_WORKSPACE_ID, url: URL_ZZ, secretCiphertext: "x" });
    const { store, state } = fakeStore(init);
    const f = form();
    const plan = planConversion({ form: f, direction: "forward", mode: "self-hosted" });
    if (!plan.ok) throw new Error("plan refusé");
    const result = await applyConversion(store, f, plan, KEY);
    expect(result).toEqual({ endpointId: "ep-existant", createdEndpoint: false });
    expect(state.endpoints).toHaveLength(1);
    expect(state.forms.f1.webhookEndpointId).toBe("ep-existant");
  });

  it("retour : restitue l'URL et détache le point", async () => {
    const init = base();
    init.endpoints.push({ id: "e1", workspaceId: DEFAULT_WORKSPACE_ID, url: URL_ZZ, secretCiphertext: "x" });
    init.forms.f1 = { workspaceId: DEFAULT_WORKSPACE_ID, webhookUrl: null, webhookEndpointId: "e1" };
    const { store, state } = fakeStore(init);
    const f = form({ webhookUrl: null, webhookEndpointId: "e1", webhookEndpoint: { id: "e1", url: URL_ZZ } });
    const plan = planConversion({ form: f, direction: "reverse", mode: "self-hosted" });
    if (!plan.ok) throw new Error("plan refusé");
    await applyConversion(store, f, plan, KEY);
    expect(state.forms.f1).toMatchObject({ webhookUrl: URL_ZZ, webhookEndpointId: null });
  });

  it("retour : échoue et ne change RIEN si le point sert un autre formulaire (rollback)", async () => {
    const init = base();
    init.endpoints.push({ id: "e1", workspaceId: DEFAULT_WORKSPACE_ID, url: URL_ZZ, secretCiphertext: "x" });
    init.forms.f1 = { workspaceId: DEFAULT_WORKSPACE_ID, webhookUrl: null, webhookEndpointId: "e1" };
    (init.forms as Record<string, unknown>).f2 = { workspaceId: DEFAULT_WORKSPACE_ID, webhookUrl: null, webhookEndpointId: "e1" };
    const { store, state } = fakeStore(init);
    const f = form({ webhookUrl: null, webhookEndpointId: "e1", webhookEndpoint: { id: "e1", url: URL_ZZ } });
    const plan = planConversion({ form: f, direction: "reverse", mode: "self-hosted" });
    if (!plan.ok) throw new Error("plan refusé");
    await expect(applyConversion(store, f, plan, KEY)).rejects.toThrow(/d'autres formulaires/);
    expect(state.forms.f1).toMatchObject({ webhookUrl: null, webhookEndpointId: "e1" });
  });

  it("aller : une erreur en cours de transaction annule la création du point", async () => {
    const { store, state } = fakeStore(base());
    const broken: ConvertStore = {
      transaction: (fn) =>
        store.transaction((tx) =>
          fn({
            ...tx,
            updateForm: async () => {
              throw new Error("panne simulée");
            },
          }),
        ),
    };
    const f = form();
    const plan = planConversion({ form: f, direction: "forward", mode: "self-hosted" });
    if (!plan.ok) throw new Error("plan refusé");
    await expect(applyConversion(broken, f, plan, KEY)).rejects.toThrow("panne simulée");
    expect(state.endpoints).toHaveLength(0);
    expect(state.forms.f1.webhookUrl).toBe(URL_ZZ);
  });
});
