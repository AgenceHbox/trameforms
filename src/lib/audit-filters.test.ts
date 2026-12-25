import { describe, expect, it } from "vitest";
import { parseAuditFilters } from "./audit-filters";

const WS = "ws-zztest";

describe("parseAuditFilters", () => {
  it("sans paramètre : borné à l'espace, page 1, aucun autre filtre", () => {
    const f = parseAuditFilters(WS, {});
    expect(f.where).toEqual({ workspaceId: WS });
    expect(f.page).toBe(1);
    expect(f.error).toBeUndefined();
  });

  it("applique action, acteur et cible (insensible à la casse pour action et cible)", () => {
    const f = parseAuditFilters(WS, { action: "webhook", actorType: "user", targetId: "ZZTEST" });
    expect(f.where).toEqual({
      workspaceId: WS,
      action: { contains: "webhook", mode: "insensitive" },
      actorType: "user",
      targetId: { contains: "ZZTEST", mode: "insensitive" },
    });
  });

  it("période : borne de fin incluse jusqu'à la fin de journée UTC", () => {
    const f = parseAuditFilters(WS, { startDate: "2026-12-01", endDate: "2026-12-07" });
    expect(f.where.createdAt).toEqual({
      gte: new Date("2026-12-01T00:00:00.000Z"),
      lte: new Date("2026-12-07T23:59:59.999Z"),
    });
  });

  it("une seule borne suffit", () => {
    expect(parseAuditFilters(WS, { startDate: "2026-12-01" }).where.createdAt).toEqual({ gte: new Date("2026-12-01T00:00:00.000Z") });
    expect(parseAuditFilters(WS, { endDate: "2026-12-01" }).where.createdAt).toEqual({ lte: new Date("2026-12-01T23:59:59.999Z") });
  });

  it("début après fin : erreur signalée, pas de filtre de date", () => {
    const f = parseAuditFilters(WS, { startDate: "2026-12-10", endDate: "2026-12-01" });
    expect(f.error).toBe("date_invalid");
    expect(f.where.createdAt).toBeUndefined();
  });

  it("dates invalides ignorées (format, jour inexistant)", () => {
    const f = parseAuditFilters(WS, { startDate: "n'importe quoi", endDate: "2026-02-31" });
    expect(f.where.createdAt).toBeUndefined();
    expect(f.startDate).toBe("");
    expect(f.endDate).toBe("");
  });

  it("le workspaceId ne peut pas être surchargé par l'URL", () => {
    const f = parseAuditFilters(WS, { workspaceId: "autre-espace" });
    expect(f.where).toEqual({ workspaceId: WS });
  });

  it("pagination : page invalide ou négative → 1 ; valeur répétée → première", () => {
    expect(parseAuditFilters(WS, { page: "3" }).page).toBe(3);
    expect(parseAuditFilters(WS, { page: "0" }).page).toBe(1);
    expect(parseAuditFilters(WS, { page: "abc" }).page).toBe(1);
    expect(parseAuditFilters(WS, { page: ["2", "9"] }).page).toBe(2);
  });

  it("pagination : page démesurée bornée à MAX_AUDIT_PAGE (skip raisonnable)", () => {
    expect(parseAuditFilters(WS, { page: "99999999999999999999" }).page).toBe(100_000);
    expect(parseAuditFilters(WS, { page: "100001" }).page).toBe(100_000);
    expect(parseAuditFilters(WS, { page: "100000" }).page).toBe(100_000);
  });
});
