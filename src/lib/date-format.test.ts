import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { frenchDateFormat } from "./date-format";

describe("frenchDateFormat", () => {
  it("écrit l'heure de Paris quel que soit le fuseau de la machine", () => {
    const format = frenchDateFormat({ dateStyle: "short", timeStyle: "short" });
    expect(format.format(new Date("2026-12-24T23:30:00Z"))).toBe("25/12/2026 00:30");
    expect(format.format(new Date("2026-07-01T12:00:00Z"))).toBe("01/07/2026 14:00");
  });

  it("est le seul moyen d'écrire une date dans l'administration", () => {
    const root = join(import.meta.dirname, "..", "app", "admin");
    const offenders = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
      .filter((file) => /new Intl\.DateTimeFormat|toLocaleDateString/.test(readFileSync(join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});
