import { describe, expect, it } from "vitest";
import {
  assertNoNestedTenantWrites,
  CrossTenantRelationError,
  CrossTenantWriteError,
  NestedTenantWriteError,
  scopedArgs,
  scopedCreate,
  scopedUpdateData,
  scopedWhere,
  TENANT_MODELS,
  TENANT_PARENT_RELATIONS,
} from "./scope";
import type { TenantContext } from "./types";

const ctxA: TenantContext = { workspaceId: "ws-a", mode: "saas", actor: { type: "user", userId: "u1", role: "ADMIN" } };

describe("TENANT_MODELS", () => {
  it("couvre tous les modèles à tenant de l'ADR §6.1", () => {
    expect([...TENANT_MODELS]).toEqual(
      expect.arrayContaining([
        "Form", "FormVersion", "Submission", "Attachment", "Delivery",
        "ApiKey", "WebhookEndpoint", "UsageCounter", "AuditLog", "Invitation", "WorkspaceDomain",
      ]),
    );
  });
});

describe("scopedWhere", () => {
  it("ajoute l'espace de la requête au filtre", () => {
    expect(scopedWhere(ctxA, { id: "f1" })).toEqual({ id: "f1", workspaceId: "ws-a" });
    expect(scopedWhere(ctxA, undefined)).toEqual({ workspaceId: "ws-a" });
  });
});

describe("scopedCreate", () => {
  it("impose l'espace et refuse une valeur différente", () => {
    expect(scopedCreate(ctxA, { slug: "contact" })).toEqual({ slug: "contact", workspaceId: "ws-a" });
    expect(() => scopedCreate(ctxA, { workspaceId: "ws-b", slug: "contact" })).toThrow(CrossTenantWriteError);
  });

  it("accepte l'espace identique explicite et remplace null", () => {
    expect(scopedCreate(ctxA, { workspaceId: "ws-a" })).toEqual({ workspaceId: "ws-a" });
    expect(scopedCreate(ctxA, { workspaceId: null })).toEqual({ workspaceId: "ws-a" });
  });

  it("scoper chaque élément d'un createMany", () => {
    expect(scopedCreate(ctxA, [{ slug: "a" }, { slug: "b" }])).toEqual([
      { slug: "a", workspaceId: "ws-a" },
      { slug: "b", workspaceId: "ws-a" },
    ]);
  });
});

describe("scopedUpdateData", () => {
  it("interdit de déplacer une ligne vers un autre espace", () => {
    expect(scopedUpdateData(ctxA, { title: "x" })).toEqual({ title: "x" });
    expect(() => scopedUpdateData(ctxA, { workspaceId: "ws-b" })).toThrow(CrossTenantWriteError);
  });

  it("refuse de détacher une ligne (workspaceId: null)", () => {
    expect(() => scopedUpdateData(ctxA, { workspaceId: null })).toThrow(CrossTenantWriteError);
  });
});

describe("assertNoNestedTenantWrites", () => {
  it("refuse les enfants à tenant imbriqués", () => {
    expect(() => assertNoNestedTenantWrites("Form", { versions: { create: [{}] } })).toThrow(NestedTenantWriteError);
    expect(() => assertNoNestedTenantWrites("Submission", { deliveries: { create: [{}] } })).toThrow(NestedTenantWriteError);
    expect(() => assertNoNestedTenantWrites("Form", { submissions: { connect: { id: "s1" } } })).toThrow(NestedTenantWriteError);
  });

  it("refuse le rattachement imbriqué à une relation parente (cross-tenant, FK simple non vérifiée)", () => {
    // Une soumission reliée par `form`/`formVersion` à un parent d'un autre espace contournerait le
    // scoping : la FK simple `formId` ne vérifie pas l'espace tant que M2 n'est pas posé.
    expect(() => assertNoNestedTenantWrites("Submission", { form: { connect: { id: "f1" } } })).toThrow(CrossTenantRelationError);
    expect(() => assertNoNestedTenantWrites("Submission", { formVersion: { connect: { id: "v1" } } })).toThrow(CrossTenantRelationError);
    expect(() => assertNoNestedTenantWrites("FormVersion", { form: { connectOrCreate: { where: { id: "f1" }, create: {} } } })).toThrow(CrossTenantRelationError);
    expect(() => assertNoNestedTenantWrites("Attachment", { submission: { connect: { id: "s1" } } })).toThrow(CrossTenantRelationError);
    expect(() => assertNoNestedTenantWrites("Delivery", { submission: { connect: { id: "s1" } } })).toThrow(CrossTenantRelationError);
  });

  it("refuse la relation `workspace` sur tout modèle à tenant", () => {
    // La relation permettrait de rattacher la ligne à un espace différent de celui de la requête ;
    // l'espace s'impose par `workspaceId`, jamais par la relation.
    expect(() => assertNoNestedTenantWrites("ApiKey", { workspace: { connect: { id: "ws-b" } } })).toThrow(CrossTenantRelationError);
    expect(() => assertNoNestedTenantWrites("WebhookEndpoint", { workspace: { connect: { id: "ws-b" } } })).toThrow(CrossTenantRelationError);
    // Même sur les modèles existants qui n'ont pas encore la relation en M1 (elle arrive en M2/M3).
    expect(() => assertNoNestedTenantWrites("Form", { workspace: { connect: { id: "ws-b" } } })).toThrow(CrossTenantRelationError);
  });

  it("laisse passer les identifiants scalaires (formId/formVersionId/submissionId)", () => {
    // Le code doit passer par l'identifiant scalaire ; c'est la clé composite (workspaceId, id) de M2
    // qui vérifiera l'espace du parent.
    expect(() => assertNoNestedTenantWrites("Submission", { formId: "f1", formVersionId: "v1" })).not.toThrow();
    expect(() => assertNoNestedTenantWrites("Delivery", { submissionId: "s1" })).not.toThrow();
    expect(() => assertNoNestedTenantWrites("ApiKey", { workspaceId: "ws-a" })).not.toThrow();
  });

  it("laisse passer les champs scalaires et Json", () => {
    expect(() => assertNoNestedTenantWrites("Form", { title: "x" })).not.toThrow();
    // Un champ Json peut contenir n'importe quelle clé fournie par le client (ex. « create ») :
    // il ne doit pas être interprété comme une écriture imbriquée.
    expect(() => assertNoNestedTenantWrites("Submission", { data: { create: "champ métier" } })).not.toThrow();
  });

  it("ne s'applique qu'aux relations connues du modèle", () => {
    // Delivery n'a pas d'enfant à tenant : rien à refuser.
    expect(() => assertNoNestedTenantWrites("Delivery", { targetUrl: "x" })).not.toThrow();
  });
});

describe("TENANT_PARENT_RELATIONS", () => {
  it("couvre les relations parentes Form/FormVersion/Submission de l'ADR §4", () => {
    expect(TENANT_PARENT_RELATIONS).toMatchObject({
      FormVersion: ["form"],
      Submission: ["form", "formVersion"],
      Attachment: ["form", "submission"],
      Delivery: ["submission"],
    });
  });
});

describe("scopedArgs (routage d'opération, utilisé par tenantDb)", () => {
  it("create : impose l'espace", () => {
    const args = { data: { slug: "contact" } };
    scopedArgs("Form", "create", args, ctxA);
    expect(args.data).toEqual({ slug: "contact", workspaceId: "ws-a" });
  });

  it("update : filtre scopé + interdiction de déplacer", () => {
    const args = { where: { id: "f1" }, data: { title: "x" } };
    scopedArgs("Form", "update", args, ctxA);
    expect(args.where).toEqual({ id: "f1", workspaceId: "ws-a" });
    expect(args.data).toEqual({ title: "x" });
    expect(() => scopedArgs("Form", "update", { where: { id: "f1" }, data: { workspaceId: "ws-b" } }, ctxA)).toThrow(
      CrossTenantWriteError,
    );
  });

  it("upsert : where, create et update scopés séparément (pas de data)", () => {
    const args = {
      where: { id: "f1" },
      create: { slug: "contact" },
      update: { title: "x" },
    };
    scopedArgs("Form", "upsert", args, ctxA);
    expect(args.where).toEqual({ id: "f1", workspaceId: "ws-a" });
    expect(args.create).toEqual({ slug: "contact", workspaceId: "ws-a" });
    expect(args.update).toEqual({ title: "x" });
  });

  it("upsert : un create ou un update vers un autre espace est refusé", () => {
    expect(() =>
      scopedArgs("Form", "upsert", { where: { id: "f1" }, create: { workspaceId: "ws-b" }, update: {} }, ctxA),
    ).toThrow(CrossTenantWriteError);
    expect(() =>
      scopedArgs("Form", "upsert", { where: { id: "f1" }, create: {}, update: { workspaceId: null } }, ctxA),
    ).toThrow(CrossTenantWriteError);
  });

  it("findUnique : le filtre d'id devient (workspaceId, id)", () => {
    const args = { where: { id: "f1" } };
    scopedArgs("Form", "findUnique", args, ctxA);
    expect(args.where).toEqual({ id: "f1", workspaceId: "ws-a" });
  });

  it("ne touche pas aux modèles hors tenant", () => {
    const args = { where: { id: "w1" } };
    scopedArgs("Workspace", "findUnique", args, ctxA);
    expect(args.where).toEqual({ id: "w1" });
  });

  it("create : refuse une relation parente imbriquée (cross-tenant)", () => {
    expect(() =>
      scopedArgs("Submission", "create", { data: { form: { connect: { id: "f1" } } } }, ctxA),
    ).toThrow(CrossTenantRelationError);
  });

  it("create : refuse la relation `workspace` (espace imposé par le contexte)", () => {
    expect(() =>
      scopedArgs("ApiKey", "create", { data: { name: "k", workspace: { connect: { id: "ws-b" } } } }, ctxA),
    ).toThrow(CrossTenantRelationError);
  });

  it("update : refuse de relier à un parent d'un autre espace via la relation", () => {
    expect(() =>
      scopedArgs("Submission", "update", { where: { id: "s1" }, data: { form: { connect: { id: "f1" } } } }, ctxA),
    ).toThrow(CrossTenantRelationError);
  });

  it("upsert : refuse create et update portant une relation parente ou `workspace`", () => {
    expect(() =>
      scopedArgs("Submission", "upsert", { where: { id: "s1" }, create: { form: { connect: { id: "f1" } } }, update: {} }, ctxA),
    ).toThrow(CrossTenantRelationError);
    expect(() =>
      scopedArgs("ApiKey", "upsert", { where: { id: "k1" }, create: { name: "k" }, update: { workspace: { connect: { id: "ws-b" } } } }, ctxA),
    ).toThrow(CrossTenantRelationError);
  });
});
