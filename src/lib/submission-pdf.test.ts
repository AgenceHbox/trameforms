import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { can } from "./auth/authz";
import { getTheme } from "./theme";
import {
  buildSubmissionPdf,
  encodePdfText,
  escapePdfString,
  gotenbergConvertHtml,
  gotenbergUrl,
  pdfFileName,
  renderSubmissionPdf,
  safeHexColor,
  submissionPdfHtml,
  submissionPdfRows,
  textWidth,
  wrapText,
  type SubmissionPdfInput,
} from "./submission-pdf";

// Vu binaire (latin1) d'un Uint8Array, pour chercher des octets CP1252 dans le PDF.
const bin = (bytes: Uint8Array): string => Buffer.from(bytes).toString("latin1");
// Recherche d'un texte dans le PDF : encodé en CP1252 comme le contenu du document.
const has = (bytes: Uint8Array, text: string): boolean => bin(bytes).includes(bin(encodePdfText(text)));

const theme = getTheme("exemple"); // charte Exemple (Aurore) : accent #C59D5F, action #2C3E50

const schema = {
  display: "form",
  components: [
    { key: "nom", type: "textfield", input: true, label: "Nom et prénom" },
    { key: "email", type: "email", input: true, label: "Adresse e-mail" },
    { key: "message", type: "textarea", input: true, label: "Message" },
    { key: "motdepasse", type: "password", input: true, label: "Mot de passe" },
    { key: "submit", type: "button", input: true, action: "submit", label: "Envoyer" },
  ],
};

const data = {
  nom: "Durand",
  email: "hélène@exemple.fr",
  message: "Bonjour — merci pour votre retour. « cordialement »",
  motdepasse: "ZZTEST-secret-ne-jamais-afficher",
  champ_libre: "valeur ZZTEST",
};

function input(overrides: Partial<SubmissionPdfInput> = {}): SubmissionPdfInput {
  return {
    theme,
    formTitle: "Formulaire de contact Exemple",
    formSlug: "contact-exemple-zztest",
    version: 3,
    reference: "1234567890123456789",
    createdAt: new Date("2026-12-18T09:26:00Z"),
    rows: submissionPdfRows(data, schema),
    attachments: [{ fileName: "devis-zztest.pdf", mimeType: "application/pdf", sizeBytes: 2048, fieldKey: "pj" }],
    ...overrides,
  };
}

describe("encodePdfText / escapePdfString", () => {
  it("encode le français en CP1252 (WinAnsiEncoding)", () => {
    expect([...encodePdfText("Hélène — €")]).toEqual([0x48, 0xe9, 0x6c, 0xe8, 0x6e, 0x65, 0x20, 0x97, 0x20, 0x80]);
    expect([...encodePdfText("« guillemets »")]).toEqual([0xab, 0x20, 0x67, 0x75, 0x69, 0x6c, 0x6c, 0x65, 0x6d, 0x65, 0x74, 0x73, 0x20, 0xbb]); // « g u i l l e m e t s »
  });

  it("remplace un caractère hors CP1252 par « ? »", () => {
    expect([...encodePdfText("a😀b")]).toEqual([0x61, 0x3f, 0x3f, 0x62]);
  });

  it("échappe ( ) et \ dans les littéraux de chaînes PDF", () => {
    const literal = escapePdfString("a(b)c\\d");
    expect(literal).toBe("a\\(b\\)c\\\\d");
    expect(Buffer.from(literal, "latin1")).toEqual(Buffer.from([0x61, 0x5c, 0x28, 0x62, 0x5c, 0x29, 0x63, 0x5c, 0x5c, 0x64]));
  });
});

describe("textWidth / wrapText", () => {
  it("estime la largeur en points (1/1000 em × taille)", () => {
    expect(textWidth("iiii", 10)).toBeCloseTo(8.88, 2); // 4 × 222
    expect(textWidth("iiii", 10, true)).toBeGreaterThan(textWidth("iiii", 10));
  });

  it("coupe les lignes trop longues sans jamais dépasser la largeur max", () => {
    const text = "Un long message ZZTEST avec des mots raisonnables et un motparticulierementlongquinepasserapasentier";
    const lines = wrapText(text, 200, 10);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(textWidth(line, 10)).toBeLessThanOrEqual(200);
    expect(lines.join(" ")).toContain("Un long message");
  });

  it("conserve les retours à la ligne explicites", () => {
    expect(wrapText("ligne1\nligne2", 500, 10)).toEqual(["ligne1", "ligne2"]);
  });
});

describe("submissionPdfRows", () => {
  it("résout les libellés depuis le schéma figé et humanize les clés restantes", () => {
    const rows = submissionPdfRows(data, schema);
    expect(rows).toContainEqual({ label: "Nom et prénom", value: "Durand" });
    expect(rows).toContainEqual({ label: "Adresse e-mail", value: "hélène@exemple.fr" });
    expect(rows).toContainEqual({ label: "Champ libre", value: "valeur ZZTEST" });
  });

  it("n'inclut jamais les champs exclus (mot de passe, signature, masqués)", () => {
    const rows = submissionPdfRows(data, schema);
    expect(rows.find((r) => r.label === "Mot de passe")).toBeUndefined();
    expect(JSON.stringify(rows)).not.toContain("ZZTEST-secret");
  });

  it("exclut les champs d'un panneau ou d'une colonne masqués (clés à plat dans la donnée)", () => {
    const rows = submissionPdfRows({ nom: "Durand", note: "ZZTEST-interne", marge: "ZZTEST-marge" }, {
      components: [
        { key: "nom", type: "textfield", input: true, label: "Nom" },
        { key: "interne", type: "panel", hidden: true, components: [{ key: "note", type: "textfield", input: true, label: "Note" }] },
        { key: "cols", type: "columns", protected: true, columns: [{ components: [{ key: "marge", type: "textfield", input: true, label: "Marge" }] }] },
      ],
    });
    expect(rows).toEqual([{ label: "Nom", value: "Durand" }]);
  });

  it("cases à cocher et questionnaire : libellés, jamais « true, false »", () => {
    const rows = submissionPdfRows({ services: { seo: true, pub: false }, vide: { seo: false }, avis: { accueil: "oui" } }, {
      components: [
        { key: "services", type: "selectboxes", input: true, label: "Services", values: [{ value: "seo", label: "Référencement" }, { value: "pub", label: "Publicité" }] },
        { key: "vide", type: "selectboxes", input: true, label: "Vide", values: [{ value: "seo", label: "Référencement" }] },
        { key: "avis", type: "survey", input: true, label: "Avis", questions: [{ value: "accueil", label: "Accueil" }], values: [{ value: "oui", label: "Satisfait" }] },
      ],
    });
    expect(rows).toEqual([
      { label: "Services", value: "Référencement" },
      { label: "Vide", value: "—" },
      { label: "Avis", value: "Accueil : Satisfait" },
    ]);
  });

  it("masque aussi un champ sensible imbriqué dans un datagrid (ligne hors schéma agrégée)", () => {
    const gridSchema = {
      display: "form",
      components: [
        {
          key: "tableau",
          type: "datagrid",
          input: true,
          label: "Tableau",
          components: [
            { key: "ligne", type: "textfield", input: true, label: "Ligne" },
            { key: "secret", type: "password", input: true, label: "Secret" },
          ],
        },
      ],
    };
    const rows = submissionPdfRows(
      { tableau: [{ ligne: "a ZZTEST", secret: "ZZTEST-mot-de-passe" }, { ligne: "b", secret: "ZZTEST-autre" }] } as Record<string, unknown>,
      gridSchema,
    );
    expect(JSON.stringify(rows)).not.toContain("ZZTEST-mot-de-passe");
    expect(JSON.stringify(rows)).not.toContain("ZZTEST-autre");
    // la ligne non sensible du datagrid reste lisible, le secret est retiré de l'agrégat
    expect(rows.find((r) => r.label === "Tableau")?.value).toBe("a ZZTEST, b");
    // et le secret n'apparaît nulle part dans le PDF généré
    const pdf = buildSubmissionPdf(
      input({
        rows,
        attachments: [],
      }),
    );
    expect(bin(pdf)).not.toContain("ZZTEST-mot-de-passe");
    expect(bin(pdf)).not.toContain("ZZTEST-autre");
  });
});

describe("pdfFileName", () => {
  it("construit un nom de fichier ASCII sûr pour l'en-tête Content-Disposition", () => {
    expect(pdfFileName("form-zztest", "1234567890123456789")).toBe("reponse-form-zztest-1234567890123456789.pdf");
    // slug hostile (script publish-form non filtré) : jamais de guillemet, antislash, CR/LF ou non-ASCII
    expect(pdfFileName('zz"te\\st\r\nX', "ref")).toBe("reponse-zz-te-st-X-ref.pdf");
    expect(pdfFileName("", "")).toBe("reponse-x-x.pdf");
    expect(pdfFileName("éàù", "réf")).toBe("reponse-x-r-f.pdf");
  });
});

describe("safeHexColor", () => {
  it("garde un #RRGGBB valide et remplace toute autre valeur par le repli", () => {
    expect(safeHexColor("#C59D5F")).toBe("#C59D5F");
    expect(safeHexColor("#c59d5f")).toBe("#c59d5f");
    expect(safeHexColor("red")).toBe("#808080");
    expect(safeHexColor("#12345")).toBe("#808080");
    expect(safeHexColor("#GGGGGG")).toBe("#808080");
    expect(safeHexColor("#123456; } body { background: url(//evil)")).toBe("#808080");
  });

  it("un thème aux couleurs invalides ne produit jamais un opérateur NaN dans le PDF ni une injection CSS dans le HTML", () => {
    const badTheme = { ...theme, name: "ZZTEST", colors: { ...theme.colors, accent: "url(//evil.example)" } };
    const pdf = buildSubmissionPdf(input({ theme: badTheme }));
    expect(bin(pdf)).not.toContain("NaN");
    const html = submissionPdfHtml(input({ theme: badTheme }));
    expect(html).not.toContain("url(//evil.example)");
    expect(html).toContain("#808080");
  });
});

describe("buildSubmissionPdf", () => {
  it("produit un PDF 1.4 structuré et valide (en-tête, objets, xref, trailer)", () => {
    const pdf = buildSubmissionPdf(input());
    const raw = bin(pdf);
    expect(raw.startsWith("%PDF-1.4\n")).toBe(true);
    expect(raw.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(raw).toContain("/Type /Catalog");
    expect(raw).toContain("/Type /Pages");
    expect(raw).toContain("/Type /Page ");
    expect(raw).toContain("/Encoding /WinAnsiEncoding");
    expect(raw).toContain("/BaseFont /Helvetica-Bold");
    expect(raw).toContain("trailer");
    expect(raw).toContain("/Root 1 0 R");
    // startxref pointe bien sur la table xref
    const m = /startxref\n(\d+)\n%%EOF/.exec(raw);
    expect(m).not.toBeNull();
    const startxref = Number(m![1]);
    expect(raw.slice(startxref, startxref + 4)).toBe("xref");
    // chaque objet déclaré a son offset dans la xref
    const xref = raw.slice(startxref);
    const entries = [...xref.matchAll(/^(\d{10}) 00000 n $/gm)].map((e) => Number(e[1]));
    expect(entries.length).toBeGreaterThanOrEqual(6);
    for (const offset of entries) expect(raw.slice(offset, offset + 6)).toMatch(/^\d+ 0 ob/);
  });

  it("xref strictement bien formée : chaque ligne est « NNNNNNNNNN GGGGG n|f », /Size cohérent, et chaque /Length égale la taille réelle du stream", () => {
    const pdf = buildSubmissionPdf(input());
    const raw = bin(pdf);
    const m = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(raw);
    expect(m).not.toBeNull();
    const size = Number(m![1]);
    expect(raw).toContain(`/Size ${size} `);
    const lines = m![2].split("\n").filter((l) => l.length > 0);
    expect(lines.length).toBe(size); // entrées 0..size-1, aucune entrée corrompue
    for (const line of lines) expect(line).toMatch(/^\d{10} \d{5} [nf] $/);
    // chaque entrée « n » pointe bien sur « <n> 0 obj »
    lines.forEach((line, n) => {
      if (line.endsWith(" n ")) {
        const offset = Number(line.slice(0, 10));
        expect(raw.slice(offset, offset + 20)).toMatch(new RegExp(`^${n} 0 obj`));
      }
    });
    // /Length == octets réels du stream (le contenu est en CP1252 : 1 caractère = 1 octet)
    for (const sm of raw.matchAll(/\/Length (\d+) >>\nstream\n/g)) {
      const len = Number(sm[1]);
      const start = sm.index! + sm[0].length;
      const end = raw.indexOf("\nendstream", start);
      expect(end - start).toBe(len);
    }
  });

  it("contient le titre, la charte, les libellés résolus et les valeurs en CP1252", () => {
    const pdf = buildSubmissionPdf(input());
    expect(has(pdf, "Formulaire de contact Exemple")).toBe(true);
    expect(has(pdf, "Exemple — Association de voyage")).toBe(true);
    expect(has(pdf, "Nom et prénom")).toBe(true);
    expect(has(pdf, "Durand")).toBe(true);
    expect(has(pdf, "hélène@exemple.fr")).toBe(true);
    // « (1) » est échappé dans le littéral PDF : on cherche le libellé de section seul
    expect(has(pdf, "Pièces jointes")).toBe(true);
    expect(has(pdf, "devis-zztest.pdf")).toBe(true);
    expect(has(pdf, "référence 1234567890123456789")).toBe(true);
    // le mot de passe de test n'apparaît nulle part
    expect(has(pdf, "ZZTEST-secret-ne-jamais-afficher")).toBe(false);
    // le filet de marque utilise la couleur d'accent de la charte (#C59D5F → 0.773 0.616 0.373)
    expect(bin(pdf)).toContain("0.773 0.616 0.373 rg");
  });

  it("passe à la page suivante quand le contenu déborde (plusieurs pages, /Count)", () => {
    const manyRows = Array.from({ length: 80 }, (_, i) => ({ label: `Question ${i + 1}`, value: `Réponse ZZTEST numéro ${i + 1}` }));
    const pdf = buildSubmissionPdf(input({ rows: manyRows, attachments: [] }));
    const raw = bin(pdf);
    const count = /\/Count (\d+)/.exec(raw);
    expect(count).not.toBeNull();
    expect(Number(count![1])).toBeGreaterThanOrEqual(2);
    expect(raw.match(/\/Type \/Page /g)!.length).toBe(Number(count![1]));
  });
});

describe("gotenbergUrl", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("retient une URL HTTPS en retirant les slashs de fin", () => {
    expect(gotenbergUrl({ GOTENBERG_URL: "https://gotenberg.example:3000/" })).toBe("https://gotenberg.example:3000");
  });

  it("désactive le connecteur si l'URL est vide ou invalide", () => {
    expect(gotenbergUrl({})).toBeNull();
    expect(gotenbergUrl({ GOTENBERG_URL: "   " })).toBeNull();
    expect(gotenbergUrl({ GOTENBERG_URL: "ftp://x" })).toBeNull();
    expect(gotenbergUrl({ GOTENBERG_URL: "gotenberg.local" })).toBeNull();
  });

  // Le connecteur reçoit le récapitulatif complet d'une réponse (données personnelles) : mêmes
  // règles que l'outbox des webhooks (checkWebhookUrl), appliquées ici à GOTENBERG_URL.
  it("en production, refuse une URL http:// même sur un hôte approuvé", () => {
    expect(
      gotenbergUrl({ NODE_ENV: "production", WEBHOOK_ALLOWED_HOSTS: "gotenberg.example", GOTENBERG_URL: "http://gotenberg.example:3000" }),
    ).toBeNull();
  });

  it("en production, refuse un hôte hors de WEBHOOK_ALLOWED_HOSTS", () => {
    expect(
      gotenbergUrl({ NODE_ENV: "production", WEBHOOK_ALLOWED_HOSTS: "gotenberg.example", GOTENBERG_URL: "https://autre.example:3000" }),
    ).toBeNull();
  });

  it("en production sans WEBHOOK_ALLOWED_HOSTS, refuse toute URL (aucune destination approuvée)", () => {
    expect(gotenbergUrl({ NODE_ENV: "production", GOTENBERG_URL: "https://gotenberg.example:3000" })).toBeNull();
  });

  it("refuse une URL contenant des identifiants (user:pass@hôte), même en développement", () => {
    expect(gotenbergUrl({ NODE_ENV: "development", GOTENBERG_URL: "https://user:pass@gotenberg.example:3000" })).toBeNull();
  });

  it("en production, retient une URL https sur un hôte approuvé (sous-domaines via « .exemple »)", () => {
    expect(
      gotenbergUrl({ NODE_ENV: "production", WEBHOOK_ALLOWED_HOSTS: ".example", GOTENBERG_URL: "https://gotenberg.example:3000/" }),
    ).toBe("https://gotenberg.example:3000");
  });
});

describe("submissionPdfHtml", () => {
  it("produit un HTML self-contained, échappé, avec la charte et les libellés", () => {
    const html = submissionPdfHtml(input());
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain('lang="fr"');
    expect(html).toContain("#C59D5F"); // filet de marque Exemple
    expect(html).toContain("Nom et prénom");
    expect(html).toContain("Durand");
    expect(html).toContain("devis-zztest.pdf");
    expect(html).not.toContain("ZZTEST-secret");
  });

  it("échappe le HTML injecté dans les valeurs", () => {
    const html = submissionPdfHtml(input({ rows: [{ label: "Note", value: "<script>alert(1)</script>" }] }));
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("gotenbergConvertHtml", () => {
  it("poste le HTML en multipart sur /forms/chromium/convert/html et renvoie le PDF", async () => {
    const fakePdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // "%PDF-"
    const fetchFn = vi.fn(async () => new Response(fakePdf, { status: 200 }));
    const pdf = await gotenbergConvertHtml("<html>ZZTEST</html>", "https://gotenberg.example", fetchFn as unknown as typeof fetch);
    expect([...pdf]).toEqual([...fakePdf]);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://gotenberg.example/forms/chromium/convert/html");
    expect(init.method).toBe("POST");
    expect(String(init.headers && (init.headers as Record<string, string>)["Content-Type"])).toContain("multipart/form-data");
    const bodyText = Buffer.from(init.body as Uint8Array).toString("utf8");
    expect(bodyText).toContain('name="files"; filename="index.html"');
    expect(bodyText).toContain("<html>ZZTEST</html>");
  });

  it("lève une erreur si Gotenberg ne répond pas 200", async () => {
    const fetchFn = vi.fn(async () => new Response("ko", { status: 500 }));
    await expect(gotenbergConvertHtml("<html></html>", "https://gotenberg.example", fetchFn as unknown as typeof fetch)).rejects.toThrow("500");
  });
});

describe("renderSubmissionPdf", () => {
  it("sans GOTENBERG_URL, utilise le générateur interne (PDF interne valide)", async () => {
    const pdf = await renderSubmissionPdf(input(), {});
    expect(bin(pdf).startsWith("%PDF-1.4")).toBe(true);
  });

  it("avec GOTENBERG_URL, rend via Gotenberg quand il répond", async () => {
    const fakePdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x39, 0x39]);
    const fetchFn = vi.fn(async () => new Response(fakePdf, { status: 200 }));
    const pdf = await renderSubmissionPdf(input(), { GOTENBERG_URL: "https://gotenberg.example/" }, fetchFn as unknown as typeof fetch);
    expect([...pdf]).toEqual([...fakePdf]);
  });

  it("avec GOTENBERG_URL, repli sur le générateur interne si Gotenberg échoue", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn(async () => {
      throw new Error("connexion refusée");
    });
    const pdf = await renderSubmissionPdf(input(), { GOTENBERG_URL: "https://gotenberg.example" }, fetchFn as unknown as typeof fetch);
    expect(bin(pdf).startsWith("%PDF-1.4")).toBe(true);
    expect(has(pdf, "Durand")).toBe(true);
    vi.restoreAllMocks();
  });

  it("avec une GOTENBERG_URL rejetée par checkWebhookUrl (production, http), replie SANS aucun fetch", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn(async () => new Response(new Uint8Array([0x25, 0x50]), { status: 200 }));
    const pdf = await renderSubmissionPdf(
      input(),
      { NODE_ENV: "production", WEBHOOK_ALLOWED_HOSTS: "gotenberg.example", GOTENBERG_URL: "http://gotenberg.example:3000" },
      fetchFn as unknown as typeof fetch,
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(bin(pdf).startsWith("%PDF-1.4")).toBe(true);
    expect(has(pdf, "Durand")).toBe(true);
    vi.restoreAllMocks();
  });

  it("jamais de redirection suivie (redirect: manual) : une 3xx lève et replie sur le PDF interne", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchFn = vi.fn(
      async () => new Response(null, { status: 307, headers: { Location: "https://autre-hote.example/collecte-zztest" } }),
    );
    await expect(gotenbergConvertHtml("<html>ZZTEST</html>", "https://gotenberg.example", fetchFn as unknown as typeof fetch)).rejects.toThrow("307");
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.redirect).toBe("manual");
    const pdf = await renderSubmissionPdf(input(), { GOTENBERG_URL: "https://gotenberg.example" }, fetchFn as unknown as typeof fetch);
    expect(bin(pdf).startsWith("%PDF-1.4")).toBe(true);
    expect(has(pdf, "Durand")).toBe(true);
    vi.restoreAllMocks();
  });
});

describe("autorisation du téléchargement (matrice can())", () => {
  it("tout rôle membre peut lire une réponse (submissions:read), donc télécharger son PDF", () => {
    for (const role of ["VIEWER", "EDITOR", "ADMIN", "OWNER"] as const) {
      expect(can(role, "submissions:read")).toBe(true);
    }
  });

  it("le PDF d'une réponse individuelle n'exige pas submissions:export (réservé au CSV en masse)", () => {
    expect(can("VIEWER", "submissions:export")).toBe(false);
    expect(can("EDITOR", "submissions:export")).toBe(false);
    expect(can("ADMIN", "submissions:export")).toBe(true);
  });
});
