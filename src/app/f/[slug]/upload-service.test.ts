import { describe, expect, it } from "vitest";
import { withUploadUrls, createUploadService } from "./upload-service";

describe("withUploadUrls", () => {
  it("pointe chaque champ fichier vers /api/uploads sans modifier le schéma reçu", () => {
    const schema = {
      display: "wizard",
      components: [
        { key: "page1", type: "panel", components: [{ key: "q5_cv", type: "file", storage: "url", url: "/api/uploads" }] },
        { key: "cols", type: "columns", columns: [{ components: [{ key: "q6 photo", type: "file" }] }] },
      ],
    };
    const patched = withUploadUrls(schema, "pré-inscription");
    expect(patched.components[0].components?.[0]).toMatchObject({
      storage: "url",
      url: "/api/uploads?form=pr%C3%A9-inscription&field=q5_cv",
    });
    expect((patched.components[1] as unknown as { columns: { components: { url: string }[] }[] }).columns[0].components[0].url).toBe(
      "/api/uploads?form=pr%C3%A9-inscription&field=q6%20photo",
    );
    expect(schema.components[0].components?.[0].url).toBe("/api/uploads");
  });
});

it("simule le dépôt en aperçu sans défi ni écriture réseau", async () => {
  const file = new File(["aperçu"], "test.txt");
  const item = await createUploadService(true).uploadFile("url", file, "test.txt", "");
  expect(item).toMatchObject({ name: "test.txt", size: file.size });
  expect(item).not.toHaveProperty("url");
});
