import { describe, expect, it } from "vitest";
import { validateSubmission } from "./validate";
import type { FormioSchema } from "./jotform/import";
import { SIGNATURE_MAX_LENGTH, SIGNATURE_PREFIX, parseSignatureValue } from "./signature-dessin";

const PNG = `${SIGNATURE_PREFIX}iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAfbLI3wAAAABJRU5ErkJggg==`;

const schema = (): FormioSchema =>
  ({ display: "form", components: [{ key: "sig", type: "signatureDessin", input: true, label: "Signature" }] }) as unknown as FormioSchema;

describe("signature : valeur", () => {
  it("aucune valeur si non signée", () => {
    expect(parseSignatureValue("")).toBeNull();
    expect(parseSignatureValue(undefined)).toBeNull();
    expect(parseSignatureValue("   ")).toBeNull();
  });

  it("PNG en data URL si signée ; jamais un autre format", () => {
    expect(parseSignatureValue(PNG)).toBe(PNG);
    expect(parseSignatureValue("data:image/jpeg;base64,AAAA")).toBeNull();
    expect(parseSignatureValue("data:image/svg+xml;base64,AAAA")).toBeNull();
    expect(parseSignatureValue(`${SIGNATURE_PREFIX}${"A".repeat(SIGNATURE_MAX_LENGTH)}`)).toBeNull();
  });
});

describe("signature : validation serveur", () => {
  it("accepte vide et PNG", () => {
    expect(validateSubmission(schema(), {}).errors).toEqual([]);
    expect(validateSubmission(schema(), { sig: "" }).errors).toEqual([]);
    expect(validateSubmission(schema(), { sig: PNG }).errors).toEqual([]);
  });

  it("refuse un autre format et une valeur trop longue", () => {
    expect(validateSubmission(schema(), { sig: "data:image/jpeg;base64,AAAA" }).errors.length).toBeGreaterThan(0);
    expect(validateSubmission(schema(), { sig: `${SIGNATURE_PREFIX}${"A".repeat(SIGNATURE_MAX_LENGTH)}` }).errors.length).toBeGreaterThan(0);
  });
});
