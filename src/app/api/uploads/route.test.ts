import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { solveChallenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { newChallenge } from "@/lib/altcha";
import { getPublicTenantContext } from "@/lib/tenant/context";
import { tenantDb } from "@/lib/tenant/db";
import { sqlQuotaTx } from "@/lib/tenant/quotas-sql";
import { defaultContext } from "@/lib/tenant/types";

// Base et formulaires simulés : la route est testée sans PostgreSQL, le disque est réel (dossier temporaire).
const created: Record<string, unknown>[] = [];
const attachmentCreate = vi.hoisted(() => vi.fn());
// Anti-rejeu ALTCHA : signatures déjà inscrites par la base simulée (clé primaire de AltchaReplay).
const replayed = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/tenant/context", () => ({
  getPublicTenantContext: vi.fn(async () => ({
    workspaceId: "00000000-0000-4000-8000-000000000001",
    mode: "self-hosted",
    actor: { type: "public" },
  })),
  requestHost: vi.fn(() => "localhost"),
}));
vi.mock("@/lib/tenant/db", () => ({
  tenantDb: vi.fn(
    async (
      _ctx: unknown,
      fn: (db: {
        attachment: { create: typeof attachmentCreate };
        workspace: { findUniqueOrThrow: () => Promise<{ planCode: string }> };
        altchaReplay: { create: (args: { data: { signature: string } }) => Promise<{ signature: string }> };
      }) => unknown,
    ) =>
      fn({
        attachment: { create: attachmentCreate },
        workspace: { findUniqueOrThrow: async () => ({ planCode: "self-hosted" }) },
        altchaReplay: {
          create: async ({ data }: { data: { signature: string } }) => {
            if (replayed.has(data.signature)) throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
            replayed.add(data.signature);
            return { signature: data.signature };
          },
        },
      }),
  ),
}));
// Le quota de stockage est réservé dans la transaction de dépôt : la couche SQL réelle est remplacée
// (pas de PostgreSQL ici) par un compteur factice qui accepte tout en self-hosted.
vi.mock("@/lib/tenant/quotas-sql", () => ({
  sqlQuotaTx: vi.fn(() => ({
    incrementConditional: async () => 1,
    countUnderLock: async () => 0,
    release: async () => 0,
  })),
}));
vi.mock("@/lib/forms", () => ({
  getPublishedForm: vi.fn(async (_db: unknown, slug: string) =>
    slug !== "dossier"
      ? null
      : {
          form: { id: "form-1", slug: "dossier", legacyFormId: null },
          version: {
            schema: {
              display: "form",
              components: [
                { key: "q5_cv", type: "file", input: true, label: "CV", storage: "url" },
                { key: "q6_photo", type: "file", input: true, label: "Photo", filePattern: "image/*", fileMaxSize: "1KB" },
                { key: "q7_nom", type: "textfield", input: true, label: "Nom" },
              ],
            },
          },
        },
  ),
}));

attachmentCreate.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => {
  created.push(data);
  return { id: "att-1", ...data };
});

const { POST } = await import("./route");

let dir: string;
beforeAll(() => {
  process.env.ALTCHA_HMAC_KEY = "secret-de-test";
  dir = mkdtempSync(path.join(tmpdir(), "uploads-"));
  process.env.UPLOAD_DIR = dir;
  process.env.UPLOAD_MAX_BYTES = String(64 * 1024);
  process.env.FORMS_PUBLIC_URL = "https://forms.example/";
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  created.length = 0;
});

async function uploadToken() {
  const challenge = await newChallenge(defaultContext(), "upload");
  const solution = await solveChallenge({ challenge, deriveKey });
  return Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
}

const PDF = Buffer.from("%PDF-1.7\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");

async function upload(options: { file?: Blob; name?: string; field?: string; altcha?: string | null; form?: string; ip?: string }) {
  const body = new FormData();
  if (options.file) body.append("file", options.file, options.name ?? "cv.pdf");
  const headers = new Headers({ "x-forwarded-for": options.ip ?? "203.0.113.1" });
  const altcha = options.altcha === undefined ? await uploadToken() : options.altcha;
  if (altcha) headers.set("x-altcha", altcha);
  const url = `http://localhost/api/uploads?form=${options.form ?? "dossier"}&field=${options.field ?? "q5_cv"}`;
  const response = await POST(new NextRequest(url, { method: "POST", body, headers }));
  return { status: response.status, body: await response.json() };
}

describe("POST /api/uploads", () => {
  it("enregistre un fichier valide sous une clé aléatoire et rend son URL", async () => {
    const { status, body } = await upload({ file: new Blob([PDF], { type: "text/html" }), name: "../CV Inès.pdf" });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: "CV Inès.pdf", size: PDF.length, type: "application/pdf" });
    expect(body.storageKey).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(body.url).toBe(`https://forms.example/uploads/${body.storageKey}/CV%20In%C3%A8s.pdf`);
    expect(created).toEqual([
      { formId: "form-1", fieldKey: "q5_cv", fileName: "CV Inès.pdf", mimeType: "application/pdf", sizeBytes: PDF.length, storageKey: body.storageKey, workspaceId: "00000000-0000-4000-8000-000000000001", storageLayout: "FLAT" },
    ]);
    // Sur le disque : la clé seule, jamais le nom fourni par l'internaute.
    expect(readdirSync(dir)).toContain(body.storageKey);
    expect(readFileSync(path.join(dir, body.storageKey))).toEqual(PDF);
  }, 60_000);

  it("refuse un fichier trop gros (plafond global puis plafond du champ)", async () => {
    const big = new Blob([PDF, Buffer.alloc(70 * 1024)]);
    expect((await upload({ file: big })).status).toBe(413);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2048)]);
    const result = await upload({ file: new Blob([png]), name: "photo.png", field: "q6_photo" });
    expect(result.status).toBe(413);
    expect(result.body.error).toContain("1 Ko");
    expect(created).toEqual([]);
  }, 60_000);

  it("refuse un corps sans Content-Length qui dépasse le plafond, sans le tamponner en entier", async () => {
    // Flux quasi infini (64 Mo annoncés en morceaux de 16 Ko), transmis en chunked, sans Content-Length.
    let pulled = 0;
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled === 4096) return controller.close();
        pulled++;
        controller.enqueue(new Uint8Array(16 * 1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const headers = new Headers({
      "x-forwarded-for": "203.0.113.2",
      "x-altcha": await uploadToken(),
      "content-type": "multipart/form-data; boundary=----borne",
    });
    const request = new NextRequest("http://localhost/api/uploads?form=dossier&field=q5_cv", {
      method: "POST",
      body,
      headers,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1]);
    expect(request.headers.get("content-length")).toBeNull();
    const formData = vi.spyOn(request, "formData");
    const response = await POST(request);
    expect(response.status).toBe(413);
    expect(formData).not.toHaveBeenCalled();
    expect(cancelled).toBe(true);
    // Plafond 64 Ko + 64 Ko d'enveloppe : lecture arrêtée après une poignée de morceaux.
    expect(pulled * 16 * 1024).toBeLessThanOrEqual(64 * 1024 * 2 + 3 * 16 * 1024);
    expect(created).toEqual([]);
  }, 60_000);

  it("accepte les présentations PowerPoint (ppt, pptx) et OpenDocument (odp)", async () => {
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504), Buffer.from("PowerPoint Document", "utf16le")]);
    const local = (name: string) => {
      const header = Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50, 0);
      header.writeUInt16LE(Buffer.byteLength(name), 26);
      return Buffer.concat([header, Buffer.from(name)]);
    };
    const odp = Buffer.concat([local("mimetype"), Buffer.from("application/vnd.oasis.opendocument.presentation")]);
    const pptx = Buffer.concat([local("[Content_Types].xml"), Buffer.from("<Types/>"), local("ppt/presentation.xml")]);
    const cases = [
      { file: ole, name: "soutenance.ppt", mime: "application/vnd.ms-powerpoint" },
      { file: pptx, name: "soutenance.pptx", mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation" },
      { file: odp, name: "soutenance.odp", mime: "application/vnd.oasis.opendocument.presentation" },
    ];
    for (const { file, name, mime } of cases) {
      const { status, body } = await upload({ file: new Blob([file]), name });
      expect(status).toBe(201);
      expect(body).toMatchObject({ name, type: mime });
    }
    // Présentation renommée en .pdf : extension contredite par le contenu.
    expect((await upload({ file: new Blob([ole]), name: "soutenance.pdf" })).status).toBe(415);
    expect(created.map((row) => row.mimeType)).toEqual(cases.map((c) => c.mime));
  }, 60_000);

  it("refuse un mauvais type, vérifié sur le contenu et pas sur l'extension", async () => {
    const before = readdirSync(dir).length;
    const exe = new Blob([Buffer.from("MZ\x90\x00 programme")], { type: "application/pdf" });
    expect((await upload({ file: exe, name: "cv.pdf" })).status).toBe(415);
    // PDF authentique mais extension mensongère.
    expect((await upload({ file: new Blob([PDF]), name: "photo.png" })).status).toBe(415);
    // PDF dans un champ réservé aux images.
    expect((await upload({ file: new Blob([PDF]), name: "cv.pdf", field: "q6_photo" })).status).toBe(415);
    expect(created).toEqual([]);
    expect(readdirSync(dir)).toHaveLength(before);
  }, 60_000);

  it("refuse un envoi sans jeton ALTCHA, avec un jeton rejoué ou un jeton de soumission", async () => {
    expect((await upload({ file: new Blob([PDF]), altcha: null })).status).toBe(403);
    const token = await uploadToken();
    expect((await upload({ file: new Blob([PDF]), altcha: token })).status).toBe(201);
    expect((await upload({ file: new Blob([PDF]), altcha: token })).status).toBe(403);
    const challenge = await newChallenge(defaultContext(), "submit");
    const solution = await solveChallenge({ challenge, deriveKey });
    const submitToken = Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
    expect((await upload({ file: new Blob([PDF]), altcha: submitToken })).status).toBe(403);
  }, 60_000);

  it("refuse un formulaire inconnu, un champ qui n'est pas un fichier et un envoi sans fichier", async () => {
    expect((await upload({ file: new Blob([PDF]), form: "inconnu" })).status).toBe(404);
    expect((await upload({ file: new Blob([PDF]), field: "q7_nom" })).status).toBe(400);
    expect((await upload({})).status).toBe(400);
  }, 60_000);

  it("limite le débit par IP", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await upload({ altcha: null, ip: "198.51.100.7" })).status);
    expect(statuses.slice(0, 30).every((status) => status === 403)).toBe(true);
    expect(statuses[30]).toBe(429);
  });

  it("refuse au-delà du quota de stockage en saas (réservation atomique), sans rien créer", async () => {
    // Espace saas, plan de démonstration, quota de stockage déjà atteint (incrément conditionnel → null).
    vi.mocked(getPublicTenantContext).mockResolvedValueOnce({
      workspaceId: "00000000-0000-4000-8000-000000000001",
      mode: "saas",
      actor: { type: "public" },
    });
    // Double partiel du client Prisma : seul le sous-ensemble utilisé par la route est fourni.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    vi.mocked(tenantDb).mockImplementationOnce(async (_ctx: unknown, fn: (db: any) => any) =>
      fn({ attachment: { create: attachmentCreate }, workspace: { findUniqueOrThrow: async () => ({ planCode: "demo-free" }) } }),
    );
    vi.mocked(sqlQuotaTx).mockReturnValueOnce({
      incrementConditional: async () => null, // quota atteint
      countUnderLock: async () => 0,
      release: async () => 0,
    } as never);

    const { status } = await upload({ file: new Blob([PDF]) });

    expect(status).toBe(429);
    expect(created).toEqual([]);
  }, 60_000);
});
