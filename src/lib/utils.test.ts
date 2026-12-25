import { describe, expect, it } from "vitest";
import { cn } from "./utils";

describe("cn (fusion de classes des composants shadcn/ui)", () => {
  it("garde la dernière classe Tailwind en conflit et ignore les valeurs fausses", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
    expect(cn("text-sm", false, null, undefined, "font-semibold")).toBe("text-sm font-semibold");
    expect(cn({ hidden: false, block: true })).toBe("block");
  });
});
