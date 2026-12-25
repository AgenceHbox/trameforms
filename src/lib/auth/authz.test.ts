import { describe, expect, it } from "vitest";
import { can, ROLE_RANK, type AuthzAction } from "./authz";

describe("matrice des rôles (ADR 0001 §9)", () => {
  it("lecture des formulaires et soumissions : tous les rôles", () => {
    for (const role of ["OWNER", "ADMIN", "EDITOR", "VIEWER"] as const) {
      expect(can(role, "forms:read")).toBe(true);
      expect(can(role, "submissions:read")).toBe(true);
    }
  });

  it("édition et publication : OWNER/ADMIN/EDITOR, pas VIEWER", () => {
    expect(can("EDITOR", "forms:write")).toBe(true);
    expect(can("EDITOR", "forms:publish")).toBe(true);
    expect(can("VIEWER", "forms:write")).toBe(false);
    expect(can("VIEWER", "forms:publish")).toBe(false);
  });

  it("export/effacement des soumissions : OWNER/ADMIN seulement", () => {
    expect(can("ADMIN", "submissions:export")).toBe(true);
    expect(can("ADMIN", "submissions:erase")).toBe(true);
    expect(can("EDITOR", "submissions:erase")).toBe(false);
  });

  it("webhooks, rejeu, clés API, membres, notice : OWNER/ADMIN", () => {
    for (const action of ["webhooks:manage", "deliveries:retry", "api_keys:manage", "members:manage", "invitations:manage", "privacy:manage", "theme:manage"] as AuthzAction[]) {
      expect(can("ADMIN", action)).toBe(true);
      expect(can("EDITOR", action)).toBe(false);
    }
  });

  it("plan, domaines, suppression, transfert : OWNER uniquement", () => {
    for (const action of ["plan:manage", "domains:manage", "workspace:delete", "workspace:transfer"] as AuthzAction[]) {
      expect(can("OWNER", action)).toBe(true);
      expect(can("ADMIN", action)).toBe(false);
    }
  });

  it("widgets de bibliothèque : lus par tous, modifiés par OWNER/ADMIN", () => {
    expect(can("VIEWER", "widgets:read")).toBe(true);
    expect(can("ADMIN", "widgets:write")).toBe(true);
    expect(can("EDITOR", "widgets:write")).toBe(false);
  });

  it("journal d'audit : OWNER/ADMIN", () => {
    expect(can("OWNER", "audit:read")).toBe(true);
    expect(can("ADMIN", "audit:read")).toBe(true);
    expect(can("VIEWER", "audit:read")).toBe(false);
  });

  it("hiérarchie des rôles", () => {
    expect(ROLE_RANK.OWNER).toBeGreaterThan(ROLE_RANK.ADMIN);
    expect(ROLE_RANK.ADMIN).toBeGreaterThan(ROLE_RANK.EDITOR);
    expect(ROLE_RANK.EDITOR).toBeGreaterThan(ROLE_RANK.VIEWER);
  });
});
