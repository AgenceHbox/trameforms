import { describe, expect, it } from "vitest";
import { generateApiKey, hashApiKey, isValidApiKeyFormat, prefixOf, verifyApiKey } from "./api-keys";

describe("clés API (ADR 0001 §7)", () => {
  it("format tfk_<prefix 8>_<secret 32>, préfixe et empreinte cohérents", () => {
    const key = generateApiKey();
    expect(isValidApiKeyFormat(key.secret)).toBe(true);
    expect(key.secret).toMatch(/^tfk_[A-Za-z0-9]{8}_[A-Za-z0-9]{32}$/);
    expect(key.secret.startsWith(`tfk_${key.prefix}_`)).toBe(true);
    expect(hashApiKey(key.secret)).toBe(key.hash);
    expect(prefixOf(key.secret)).toBe(key.prefix);
  });

  it("vérification positive et négative (comparaison à temps constant)", () => {
    const key = generateApiKey();
    expect(verifyApiKey(key.secret, key.hash)).toBe(true);
    expect(verifyApiKey("tfk_AAAAAAAA_00000000000000000000000000000000", key.hash)).toBe(false);
    expect(verifyApiKey(key.secret, hashApiKey(generateApiKey().secret))).toBe(false);
  });

  it("préfixe null pour une clé mal formée", () => {
    expect(prefixOf("pas une clé")).toBeNull();
    expect(isValidApiKeyFormat("tfk_short_abc")).toBe(false);
  });
});
