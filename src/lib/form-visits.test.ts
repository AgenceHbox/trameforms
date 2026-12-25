import { afterEach, expect, it, vi } from "vitest";

vi.mock("./tenant/context", () => ({ listActiveWorkspaceIds: vi.fn(async () => []) }));
vi.mock("./tenant/db", () => ({ tenantDb: vi.fn() }));

const { FORM_VISIT_RETENTION_DAYS, formVisitCutoff, recordVisitSafely, visitPosition } = await import("./form-visits");

afterEach(() => vi.restoreAllMocks());

it("accepte uniquement une page existante et une clé opaque bornée", () => {
  const valid = { visitorKey: "abcd1234", pageIndex: 0, pageCount: 2 };
  expect(visitPosition({ ...valid, submitted: true })).toEqual(valid);
  for (const value of [null, {}, { ...valid, pageIndex: 2 }, { ...valid, pageCount: 1.1 },
    { ...valid, visitorKey: "a@b.c" }, { ...valid, pageCount: 1001 }]) expect(visitPosition(value)).toBeNull();
});

it("conserve une visite 90 jours", () => {
  const now = new Date("2027-01-31T12:00:00Z");
  expect(FORM_VISIT_RETENTION_DAYS).toBe(90);
  expect(formVisitCutoff(now).toISOString()).toBe("2026-11-02T12:00:00.000Z");
});

it("une erreur du suivi de visite n'est jamais propagée", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(recordVisitSafely(async () => { throw Object.assign(new Error("relation FormVisit absente"), { code: "42P01" }); })).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledWith("Suivi de visite ignoré :", "42P01");
});
