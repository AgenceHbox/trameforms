import { describe, expect, it } from "vitest";
import { toRawRequest } from "./jotform/compat";
import type { FormioComponent, FormioSchema } from "./jotform/import";
import { createRateLimiter } from "./rate-limit";
import {
  acceptsFile,
  attachmentUrl,
  detectFileType,
  fieldMaxBytes,
  fileComponents,
  parseSize,
  PENDING_TTL_MS,
  readBodyCapped,
  resolveFileValues,
  sanitizeFileName,
  storageKeyOf,
  type StoredAttachment,
} from "./uploads";
import { validateSubmission } from "./validate";

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "latin1") : Buffer.from(part)))));

// En-tête local ZIP minimal suivi d'un nom d'entrée (seuls les noms comptent pour la détection).
const zip = (...names: string[]) => bytes([0x50, 0x4b, 0x03, 0x04], Buffer.alloc(26).toString("latin1"), ...names);

describe("detectFileType", () => {
  it("reconnaît les formats de la liste blanche sur leur contenu", () => {
    expect(detectFileType(bytes("%PDF-1.7\n…"))?.mime).toBe("application/pdf");
    expect(detectFileType(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]))?.mime).toBe("image/jpeg");
    expect(detectFileType(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))?.mime).toBe("image/png");
    expect(detectFileType(bytes("GIF89a…"))?.mime).toBe("image/gif");
    expect(detectFileType(bytes("RIFF", [1, 2, 3, 4], "WEBPVP8 "))?.mime).toBe("image/webp");
    expect(detectFileType(bytes([0, 0, 0, 0x18], "ftypheic"))?.mime).toBe("image/heic");
    expect(detectFileType(bytes("{\\rtf1\\ansi"))?.mime).toBe("application/rtf");
    expect(detectFileType(zip("[Content_Types].xml", "word/document.xml"))?.extensions).toEqual(["docx"]);
    expect(detectFileType(zip("[Content_Types].xml", "xl/workbook.xml"))?.extensions).toEqual(["xlsx"]);
    expect(detectFileType(bytes([0x50, 0x4b, 0x03, 0x04], Buffer.alloc(26).toString("latin1"), "mimetypeapplication/vnd.oasis.opendocument.text"))?.extensions).toEqual(["odt"]);
    const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    expect(detectFileType(bytes(ole, Buffer.from("WordDocument", "utf16le").toString("latin1")))?.extensions).toEqual(["doc"]);
    expect(detectFileType(bytes(ole, Buffer.from("PowerPoint Document", "utf16le").toString("latin1")))?.extensions).toEqual(["ppt"]);
    expect(detectFileType(zip("[Content_Types].xml", "ppt/presentation.xml"))?.extensions).toEqual(["pptx"]);
    expect(detectFileType(bytes([0x50, 0x4b, 0x03, 0x04], Buffer.alloc(26).toString("latin1"), "mimetypeapplication/vnd.oasis.opendocument.presentation"))?.extensions).toEqual(["odp"]);
  });

  it("refuse tout le reste, y compris une archive ou un exécutable", () => {
    expect(detectFileType(bytes("MZ\x90\x00 exécutable Windows"))).toBeNull();
    expect(detectFileType(bytes("#!/bin/sh\nrm -rf /"))).toBeNull();
    expect(detectFileType(bytes("<svg xmlns=\"http://www.w3.org/2000/svg\"><script/></svg>"))).toBeNull();
    expect(detectFileType(bytes("<html><script>alert(1)</script>"))).toBeNull();
    expect(detectFileType(zip("virus.exe"))).toBeNull();
    // Conteneur OLE sans flux bureautique connu, conteneur OpenDocument d'un autre type.
    expect(detectFileType(bytes([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], "rien"))).toBeNull();
    expect(detectFileType(bytes([0x50, 0x4b, 0x03, 0x04], Buffer.alloc(26).toString("latin1"), "mimetypeapplication/epub+zip"))).toBeNull();
    expect(detectFileType(new Uint8Array())).toBeNull();
  });
});

describe("readBodyCapped", () => {
  const stream = (chunks: number, size: number) => {
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled === chunks) return controller.close();
        pulled++;
        controller.enqueue(new Uint8Array(size));
      },
      cancel() {
        cancelled = true;
      },
    });
    return { body, state: () => ({ pulled, cancelled }) };
  };

  it("rend le corps entier sous le plafond", async () => {
    const { body } = stream(3, 10);
    expect((await readBodyCapped(body, 30))?.byteLength).toBe(30);
    expect((await readBodyCapped(null, 30))?.byteLength).toBe(0);
  });

  it("s'arrête et annule le flux dès le dépassement, sans lire la suite", async () => {
    const { body, state } = stream(1_000_000, 1024);
    expect(await readBodyCapped(body, 4096)).toBeNull();
    expect(state().cancelled).toBe(true);
    expect(state().pulled).toBeLessThanOrEqual(6);
  });
});

describe("noms et tailles", () => {
  it("nettoie le nom d'origine", () => {
    expect(sanitizeFileName("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFileName("C:\\Users\\x\\CV Inès  2026.pdf")).toBe("CV Inès 2026.pdf");
    expect(sanitizeFileName('a<b>"c|d?.pdf')).toBe("abcd.pdf");
    expect(sanitizeFileName("...")).toBe("fichier");
    expect(sanitizeFileName(".htaccess")).toBe("htaccess");
    const long = sanitizeFileName(`${"x".repeat(300)}.pdf`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("lit les tailles Formio", () => {
    expect(parseSize("10MB")).toBe(10 * 1024 * 1024);
    expect(parseSize("500KB")).toBe(500 * 1024);
    expect(parseSize("1,5 MB")).toBe(1.5 * 1024 * 1024);
    expect(parseSize("2048")).toBe(2048);
    expect(parseSize("beaucoup")).toBeNull();
    expect(parseSize(undefined)).toBeNull();
  });

  it("borne le réglage du champ par le plafond global", () => {
    const field = (fileMaxSize?: string) => ({ key: "f", type: "file", fileMaxSize }) as FormioComponent;
    expect(fieldMaxBytes(field("1MB"), 10 * 1024 * 1024)).toBe(1024 * 1024);
    expect(fieldMaxBytes(field("50MB"), 10 * 1024 * 1024)).toBe(10 * 1024 * 1024);
    expect(fieldMaxBytes(field(), 10 * 1024 * 1024)).toBe(10 * 1024 * 1024);
  });

  it("applique le filePattern du champ au nom et au type détecté", () => {
    const field = (filePattern: string) => ({ key: "f", type: "file", filePattern }) as FormioComponent;
    expect(acceptsFile(field(".pdf,.jpg"), "cv.PDF", "application/pdf")).toBe(true);
    expect(acceptsFile(field(".pdf,.jpg"), "photo.png", "image/png")).toBe(false);
    expect(acceptsFile(field("image/*"), "photo.png", "image/png")).toBe(true);
    expect(acceptsFile(field("image/*"), "cv.pdf", "application/pdf")).toBe(false);
    expect(acceptsFile(field(""), "cv.pdf", "application/pdf")).toBe(true);
    expect(acceptsFile(field("*"), "cv.pdf", "application/pdf")).toBe(true);
  });
});

const schema: FormioSchema = {
  display: "wizard",
  components: [
    {
      key: "page1",
      type: "panel",
      components: [
        { key: "q5_cv", type: "file", input: true, label: "CV", storage: "url", properties: { jotformType: "control_fileupload" } },
        { key: "q6_pieces", type: "file", input: true, label: "Pièces", multiple: true, storage: "url", properties: { jotformType: "control_fileupload" } },
        { key: "cols", type: "columns", columns: [{ components: [{ key: "photo", type: "file", input: true, label: "Photo" }] }] },
        { key: "grille", type: "datagrid", components: [{ key: "dansGrille", type: "file", input: true }] },
      ],
    },
  ],
};

const KEY_A = "A".repeat(32);
const KEY_B = "B".repeat(32);
const KEY_C = "C".repeat(32);
const now = new Date("2026-11-26T12:00:00Z");
const stored = (storageKey: string, overrides: Partial<StoredAttachment> = {}): StoredAttachment => ({
  id: `id-${storageKey[0]}`,
  formId: "form-1",
  submissionId: null,
  fieldKey: "q5_cv",
  fileName: "CV Inès.pdf",
  mimeType: "application/pdf",
  sizeBytes: 1234,
  storageKey,
  storageLayout: "FLAT",
  createdAt: new Date(now.getTime() - 60_000),
  ...overrides,
});
const entry = (storageKey: string) => ({
  storage: "url",
  name: "cv-1234.pdf",
  originalName: "faux.exe",
  url: `https://forms.example/uploads/${storageKey}/CV`,
  size: 1,
  type: "text/html",
  data: { storageKey },
});
const urlFor = (a: StoredAttachment) =>
  attachmentUrl("https://forms.example", { form: "200000000000001", submission: "6012345678901234567", storageKey: a.storageKey, fileName: a.fileName });

describe("fileComponents", () => {
  it("trouve les champs fichier à la racine des données, pas ceux d'une grille", () => {
    expect(fileComponents(schema).map((c) => c.key)).toEqual(["q5_cv", "q6_pieces", "photo"]);
  });
});

describe("resolveFileValues", () => {
  const resolve = (data: Record<string, unknown>, attachments: StoredAttachment[]) =>
    resolveFileValues({ components: fileComponents(schema), data, formId: "form-1", attachments, urlFor, now });

  it("remplace la valeur du navigateur par les métadonnées du dépôt et l'URL définitive", () => {
    const result = resolve(
      { q5_cv: [entry(KEY_A)], q6_pieces: [entry(KEY_B), entry(KEY_C)] },
      [stored(KEY_A), stored(KEY_B, { fieldKey: "q6_pieces", fileName: "a.png", mimeType: "image/png" }), stored(KEY_C, { fieldKey: "q6_pieces" })],
    );
    expect(result.errors).toEqual([]);
    expect(result.attachmentIds).toEqual(["id-A", "id-B", "id-C"]);
    expect(result.data.q5_cv).toEqual([
      {
        storage: "url",
        name: "CV Inès.pdf",
        originalName: "CV Inès.pdf",
        url: `https://forms.example/uploads/200000000000001/6012345678901234567/${KEY_A}/CV%20In%C3%A8s.pdf`,
        size: 1234,
        type: "application/pdf",
      },
    ]);
  });

  it("refuse une pièce inconnue, d'un autre formulaire, d'un autre champ, déjà rattachée ou expirée", () => {
    const cases: StoredAttachment[][] = [
      [],
      [stored(KEY_A, { formId: "autre" })],
      [stored(KEY_A, { fieldKey: "q6_pieces" })],
      [stored(KEY_A, { submissionId: "deja" })],
      [stored(KEY_A, { createdAt: new Date(now.getTime() - PENDING_TTL_MS - 1) })],
    ];
    for (const attachments of cases) {
      const result = resolve({ q5_cv: [entry(KEY_A)] }, attachments);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0].path).toBe("q5_cv");
    }
  });

  it("refuse plusieurs fichiers dans un champ simple, une URL arbitraire et une même pièce citée deux fois", () => {
    expect(resolve({ q5_cv: [entry(KEY_A), entry(KEY_B)] }, [stored(KEY_A), stored(KEY_B)]).errors).toHaveLength(1);
    expect(resolve({ q5_cv: [{ url: "https://pirate.example/x.pdf" }] }, []).errors).toHaveLength(1);
    expect(resolve({ q5_cv: "https://pirate.example/x.pdf" }, []).errors).toHaveLength(1);
    const twice = resolve({ q6_pieces: [entry(KEY_B), entry(KEY_B)] }, [stored(KEY_B, { fieldKey: "q6_pieces" })]);
    expect(twice.errors).toHaveLength(1);
  });

  it("laisse passer un champ vide", () => {
    expect(resolve({ q5_cv: [] }, []).errors).toEqual([]);
    expect(resolve({}, []).errors).toEqual([]);
  });

  it("lit la clé dans data.storageKey ou dans l'URL de dépôt", () => {
    expect(storageKeyOf({ data: { storageKey: KEY_A } })).toBe(KEY_A);
    expect(storageKeyOf({ url: `https://forms.example/uploads/${KEY_B}/cv.pdf` })).toBe(KEY_B);
    expect(storageKeyOf({ url: "https://forms.example/uploads/court/cv.pdf" })).toBeNull();
    expect(storageKeyOf("texte")).toBeNull();
  });

  it("passe la validation Formio et donne des URLs au payload Jotform", () => {
    const { data } = resolve({ q5_cv: [entry(KEY_A)] }, [stored(KEY_A)]);
    expect(validateSubmission(schema, data).errors).toEqual([]);
    const raw = toRawRequest(schema, data, { legacyFormId: "200000000000001", submittedAt: now });
    expect(raw.q5_cv).toEqual([`https://forms.example/uploads/200000000000001/6012345678901234567/${KEY_A}/CV%20In%C3%A8s.pdf`]);
    expect(raw.q6_pieces).toBe("");
  });
});

describe("createRateLimiter", () => {
  it("bloque au-delà de la limite puis rouvre à la fenêtre suivante", () => {
    const allow = createRateLimiter({ limit: 2, windowMs: 1_000 });
    expect([allow("ip", 0), allow("ip", 10), allow("ip", 20)]).toEqual([true, true, false]);
    expect(allow("autre", 20)).toBe(true);
    expect(allow("ip", 1_001)).toBe(true);
  });
});
