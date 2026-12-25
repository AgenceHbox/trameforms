import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TenantContext } from "../tenant/types";

// Mêmes simulations que outbox.test.ts : la couche `tenantDb(ctx, fn)` exécute `fn` avec un client
// `delivery` injecté, et le mode est pilotable (fermeture saas des e-mails).
const delivery = vi.hoisted(() => ({
  updateMany: vi.fn(),
  update: vi.fn(),
  findFirstOrThrow: vi.fn(),
  findMany: vi.fn(),
}));
vi.mock("../tenant/db", () => ({
  tenantDb: vi.fn(async (_ctx: unknown, fn: (db: { delivery: typeof delivery }) => unknown) => fn({ delivery })),
}));
vi.mock("../tenant/context", () => ({
  listActiveWorkspaceIds: vi.fn(async () => ["ws-zztest"]),
}));

let mode = "self-hosted";
vi.mock("../mode", () => ({
  getMode: vi.fn(() => mode),
}));

import { buildRequest, deliver } from "../outbox";
import { escapeHtml, renderHtmlBody, renderSubject, renderTemplate, templateValues, templateVariables } from "./render";
import {
  BREVO_SEND_EMAIL_URL,
  buildMailRequest,
  MAIL_ADMIN_TARGET,
  MAIL_CONFIRMATION_TARGET,
  mailDeliveriesFor,
  mailRelayConfig,
  mailRelayProblem,
  MailUnavailableError,
  type MailRequestInput,
} from "./request";
import { emailFieldsFromSchema, isValidEmail, NO_EMAIL_SETTINGS, parseEmailSettings } from "./settings";

// --- Fixtures ZZTEST (aucune donnée réelle) ---------------------------------------------------------

const zzSchema = {
  display: "form",
  components: [
    { key: "nom", type: "textfield", label: "Nom" },
    { key: "email", type: "email", label: "Adresse e-mail" },
    { key: "message", type: "textarea", label: "Message" },
  ],
};

const zzSettings = {
  confirmation: {
    fieldKey: "email",
    subject: "Confirmation de votre réponse — {{formulaire}}",
    body: "Bonjour {{nom}},\n\nNous avons bien reçu votre réponse au formulaire « {{formulaire}} » le {{date}}.",
  },
  adminNotification: {
    address: "admin@zztest.invalid",
    subject: "Nouvelle réponse — {{formulaire}}",
    body: "Réponses :\n{{reponses}}",
  },
};

const zzWorkspace = { id: "ws-zztest", name: "ZZTEST Espace", theme: null };

function zzMailInput(kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN"): MailRequestInput {
  return {
    kind,
    deliveryId: "del-zztest",
    idempotencyKey: "idem-zztest",
    form: { id: "form-zztest", slug: "zztest-contact", title: "ZZTEST Contact", emailSettings: zzSettings, workspace: zzWorkspace },
    submission: {
      id: "sub-zztest",
      externalId: null,
      createdAt: new Date("2026-12-18T08:00:00Z"),
      data: { nom: 'ZZTEST <script>alert("xss")</script>', email: "repondant@zztest.invalid", message: "Bonjour" },
      attachments: [],
    },
    formVersion: { version: 3, schema: zzSchema },
  };
}

function zzMailDelivery(kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN") {
  return {
    id: "del-zztest",
    status: "PENDING",
    attempts: 0,
    kind,
    targetUrl: kind === "EMAIL_CONFIRMATION" ? MAIL_CONFIRMATION_TARGET : MAIL_ADMIN_TARGET,
    submission: {
      id: "sub-zztest",
      idempotencyKey: "idem-zztest",
      externalId: null,
      createdAt: new Date("2026-12-18T08:00:00Z"),
      data: { nom: "ZZTEST", email: "repondant@zztest.invalid", message: "Bonjour" },
      form: {
        id: "form-zztest",
        slug: "zztest-contact",
        title: "ZZTEST Contact",
        payloadFormat: "NATIVE",
        legacyFormId: null,
        emailSettings: zzSettings,
        workspace: zzWorkspace,
      },
      formVersion: { version: 3, schema: zzSchema },
      attachments: [],
    },
  };
}

// Isolation de l'environnement du shell (NODE_ENV=production exporté, etc.) : les valeurs de test
// sont posées ici et restaurées après chaque test.
beforeEach(() => {
  mode = "self-hosted";
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("WEBHOOK_ALLOWED_HOSTS", "api.brevo.com");
  vi.stubEnv("BREVO_API_KEY", "ZZTEST-cle-brevo");
  vi.stubEnv("BREVO_SENDER_EMAIL", "ne-pas-repondre@zztest.invalid");
  vi.stubEnv("BREVO_SENDER_NAME", "ZZTEST Forms");
  for (const fn of Object.values(delivery)) fn.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// --- Validation des réglages -------------------------------------------------------------------------

describe("parseEmailSettings", () => {
  it("null = aucun e-mail", () => {
    expect(parseEmailSettings(null)).toEqual({ ok: true, settings: NO_EMAIL_SETTINGS });
    expect(parseEmailSettings(undefined)).toEqual({ ok: true, settings: NO_EMAIL_SETTINGS });
  });

  it("réglages complets valides", () => {
    const parsed = parseEmailSettings(zzSettings, { emailFieldKeys: new Set(["email"]) });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.settings.confirmation?.fieldKey).toBe("email");
      expect(parsed.settings.adminNotification?.address).toBe("admin@zztest.invalid");
    }
  });

  it("adresse admin invalide refusée", () => {
    const parsed = parseEmailSettings({
      adminNotification: { address: "pas-une-adresse", subject: "Sujet", body: "Corps" },
    });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("invalide");
  });

  it("injection CRLF dans le sujet refusée", () => {
    const parsed = parseEmailSettings({
      adminNotification: { address: "admin@zztest.invalid", subject: "Sujet\r\nBcc: espion@zztest.invalid", body: "Corps" },
    });
    expect(parsed.ok).toBe(false);
  });

  it("tailles plafonnées (sujet 200, modèle 5000)", () => {
    expect(
      parseEmailSettings({ adminNotification: { address: "admin@zztest.invalid", subject: "x".repeat(201), body: "Corps" } }).ok,
    ).toBe(false);
    expect(
      parseEmailSettings({ adminNotification: { address: "admin@zztest.invalid", subject: "Sujet", body: "x".repeat(5001) } }).ok,
    ).toBe(false);
    expect(
      parseEmailSettings({ adminNotification: { address: "admin@zztest.invalid", subject: "Sujet", body: "x".repeat(5000) } }).ok,
    ).toBe(true);
  });

  it("le champ désigné doit être un champ email du formulaire", () => {
    const parsed = parseEmailSettings(zzSettings, { emailFieldKeys: new Set(["autre"]) });
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toContain("n'est pas un champ e-mail");
  });

  it("PDF de la notification : aucun par défaut, valeur inconnue refusée", () => {
    const pdfOf = (pdf?: unknown) => {
      const parsed = parseEmailSettings({ adminNotification: { ...zzSettings.adminNotification, ...(pdf === undefined ? {} : { pdf }) } });
      return parsed.ok ? parsed.settings.adminNotification?.pdf : parsed.error;
    };
    expect(pdfOf()).toBe("none");
    expect(pdfOf("link")).toBe("link");
    expect(pdfOf("attachment")).toBe("attachment");
    expect(pdfOf("public")).toContain("PDF est invalide");
  });

  it("objet invalide refusé", () => {
    expect(parseEmailSettings("email").ok).toBe(false);
    expect(parseEmailSettings({ confirmation: "oui" }).ok).toBe(false);
  });
});

describe("isValidEmail", () => {
  it("adresses valides et invalides", () => {
    expect(isValidEmail("repondant@zztest.invalid")).toBe(true);
    expect(isValidEmail("a.b+tag@sous.domaine.fr")).toBe(true);
    expect(isValidEmail("pas-de-arobase.fr")).toBe(false);
    expect(isValidEmail("espace @zztest.invalid")).toBe(false);
    expect(isValidEmail("domaine-sans-point@zztest")).toBe(false);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail(42)).toBe(false);
    // Injection d'en-tête : aucun caractère de contrôle ne passe.
    expect(isValidEmail("a@zztest.invalid\r\nBcc: espion@zztest.invalid")).toBe(false);
    expect(isValidEmail(`a@${"x".repeat(300)}.invalid`)).toBe(false);
  });
});

describe("emailFieldsFromSchema", () => {
  it("liste les composants email de premier niveau", () => {
    expect(emailFieldsFromSchema(zzSchema)).toEqual([{ key: "email", label: "Adresse e-mail" }]);
  });

  it("un email imbriqué dans un tableau (datagrid) est exclu", () => {
    const schema = { components: [{ type: "datagrid", key: "tableau", components: [{ key: "email2", type: "email", label: "E-mail" }] }] };
    expect(emailFieldsFromSchema(schema)).toEqual([]);
  });

  it("schéma invalide = liste vide", () => {
    expect(emailFieldsFromSchema(null)).toEqual([]);
    expect(emailFieldsFromSchema({})).toEqual([]);
  });
});

// --- Rendu des modèles (anti-injection HTML) -----------------------------------------------------------

describe("render", () => {
  it("escapeHtml échappe tous les caractères dangereux", () => {
    expect(escapeHtml(`<script>"&'</script>`)).toBe("&lt;script&gt;&quot;&amp;&#39;&lt;/script&gt;");
  });

  it("renderTemplate remplace les variables, inconnue = chaîne vide", () => {
    expect(renderTemplate("Bonjour {{nom}} !", { nom: "ZZTEST" })).toBe("Bonjour ZZTEST !");
    expect(renderTemplate("{{inconnu}}", {})).toBe("");
    expect(renderTemplate("{{ nom }}", { nom: "ZZTEST" })).toBe("ZZTEST");
  });

  const zzValues = (data: Record<string, unknown>, components: object[] = []) =>
    templateValues({ data, formTitle: "ZZTEST", submittedAt: new Date("2026-12-18T08:00:00Z"), schema: { components } });

  it("valeurs : tableaux joints, nombres convertis, vide = chaîne vide, objets résumés sans JSON", () => {
    const values = zzValues({ liste: ["a", "b"], nombre: 42, oui: true, vide: null, objet: { ville: "Lyon", code: "69001" } });
    expect(values).toMatchObject({ liste: "a, b", nombre: "42", oui: "true", vide: "", objet: "Lyon, 69001" });
  });

  it("champ d'un conteneur : présent dans {{reponses}} et adressable par son chemin", () => {
    const values = zzValues({ coordonnees: { ville: "Lyon" } }, [
      { key: "coordonnees", type: "container", input: true, label: "Coordonnées", components: [{ key: "ville", type: "textfield", label: "Ville" }] },
    ]);
    expect(values.reponses).toContain("- Ville : Lyon");
    expect(renderTemplate("{{coordonnees.ville}}", values)).toBe("Lyon");
  });

  it("signature et mot de passe imbriqués dans une grille ne partent jamais", () => {
    const values = zzValues(
      { signature: "data:image/png;base64,AAAA", grille: [{ nom: "ZZTEST", secret: "motdepasse-zztest" }] },
      [
        { key: "signature", type: "signature", label: "Signature" },
        {
          key: "grille",
          type: "datagrid",
          label: "Grille",
          components: [
            { key: "nom", type: "textfield", label: "Nom" },
            { key: "secret", type: "password", label: "Secret" },
          ],
        },
      ],
    );
    expect(JSON.stringify(values)).not.toMatch(/base64|motdepasse-zztest/);
    // Une grille ne figure pas dans {{reponses}} : elle s'insère par sa propre clé.
    expect(values.reponses).toBe("");
    expect(values.grille).toBe("ZZTEST");
  });

  const zzServices = {
    key: "services",
    type: "selectboxes",
    label: "Services",
    values: [
      { value: "seo", label: "Référencement" },
      { value: "pub", label: "Publicité" },
      { value: "site", label: "Site web" },
    ],
  };

  it("cases à cocher : seuls les libellés cochés, dans {{reponses}} et {{cle}}", () => {
    const values = zzValues({ services: { seo: true, pub: false, site: true } }, [zzServices]);
    expect(values.services).toBe("Référencement, Site web");
    expect(values.reponses).toBe("- Services : Référencement, Site web");
  });

  it("cases à cocher : aucune cochée = chaîne vide, option sans libellé = sa valeur", () => {
    const none = zzValues({ services: { seo: false, pub: false, site: false } }, [zzServices]);
    expect(none.services).toBe("");
    expect(none.reponses).toBe("");
    expect(zzValues({ services: { ancienne: true } }, [zzServices]).services).toBe("ancienne");
  });

  it("cases à cocher dans un conteneur ou une grille : libellés aussi", () => {
    const values = zzValues(
      { projet: { services: { seo: true, pub: false } }, grille: [{ services: { pub: true, site: false } }, { services: { site: true } }] },
      [
        { key: "projet", type: "container", input: true, label: "Projet", components: [zzServices] },
        { key: "grille", type: "datagrid", input: true, label: "Grille", components: [zzServices] },
      ],
    );
    expect(values["projet.services"]).toBe("Référencement");
    expect(values.projet).toBe("Référencement");
    expect(values.reponses).toBe("- Services : Référencement");
    expect(values.grille).toBe("Publicité, Site web");
  });

  it("cases à cocher masquées : jamais reprises", () => {
    const values = zzValues({ services: { seo: true } }, [{ ...zzServices, hidden: true }]);
    expect(values.services).toBe("");
    expect(values.reponses).toBe("");
  });

  it("mot de passe, champ masqué ou protégé de premier niveau : {{clé}} donne une chaîne vide", () => {
    const values = zzValues(
      { nom: "ZZTEST", mdp: "secret-mdp", source: "secret-source", iban: "secret-iban", note: "secret-note", libre: "hors schéma" },
      [
        { key: "nom", type: "textfield", label: "Nom" },
        { key: "mdp", type: "password", label: "Mot de passe" },
        { key: "source", type: "hidden", label: "Source" },
        { key: "iban", type: "textfield", label: "IBAN", protected: true },
        { key: "interne", type: "panel", hidden: true, components: [{ key: "note", type: "textfield", label: "Note" }] },
      ],
    );
    expect(renderTemplate("[{{mdp}}{{source}}{{iban}}{{note}}]", values)).toBe("[]");
    expect(JSON.stringify(values)).not.toContain("secret-");
    expect(renderTemplate("{{nom}} {{libre}}", values)).toBe("ZZTEST hors schéma");
  });

  it("questionnaire : « question : réponse » avec les libellés, questions sans réponse omises", () => {
    const values = zzValues({ avis: { accueil: "oui", delai: "non", prix: "" } }, [
      {
        key: "avis",
        type: "survey",
        label: "Votre avis",
        questions: [
          { value: "accueil", label: "Accueil" },
          { value: "delai", label: "Délai" },
          { value: "prix", label: "Prix" },
        ],
        values: [
          { value: "oui", label: "Satisfait" },
          { value: "non", label: "Insatisfait" },
        ],
      },
    ]);
    expect(values.avis).toBe("Accueil : Satisfait, Délai : Insatisfait");
    expect(values.reponses).toBe("- Votre avis : Accueil : Satisfait, Délai : Insatisfait");
  });

  it("une question sans réponse n'efface pas une variable réservée de même nom", () => {
    expect(zzValues({}, [{ key: "formulaire", type: "textfield", label: "Formulaire" }]).formulaire).toBe("ZZTEST");
  });

  it("templateVariables : réservées puis questions du schéma, sans mot de passe", () => {
    const schema = { components: [...zzSchema.components, { key: "secret", type: "password", label: "Secret" }] };
    expect(templateVariables(schema).map((v) => v.key)).toEqual(["formulaire", "date", "reponses", "nom", "email", "message"]);
    expect(templateVariables(null)).toHaveLength(3);
  });

  it("le sujet rendu n'a plus aucun caractère de contrôle (anti-injection d'en-tête)", () => {
    const subject = renderSubject("Sujet {{x}}", { x: "valeur\r\nBcc: espion@zztest.invalid" });
    expect(subject).not.toMatch(/[\r\n\x00-\x1f]/);
    expect(subject).toContain("valeurBcc: espion@zztest.invalid");
  });

  it("le corps HTML échappe les valeurs des répondants (pas de HTML injecté)", () => {
    const html = renderHtmlBody("Bonjour {{nom}} !", { nom: '<img src=x onerror="alert(1)">' }, "Sujet");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("<html lang=\"fr\">");
  });

  it("le corps HTML convertit les sauts de ligne en <br>", () => {
    const html = renderHtmlBody("ligne1\nligne2", {}, "Sujet");
    expect(html).toContain("ligne1<br>\nligne2");
  });

  it("templateValues : {{formulaire}}, {{date}}, {{reponses}} et clés de la réponse", () => {
    const values = templateValues({
      data: { nom: "ZZTEST", email: "repondant@zztest.invalid", message: "Bonjour" },
      formTitle: "ZZTEST Contact",
      submittedAt: new Date("2026-12-18T08:00:00Z"),
      schema: zzSchema,
    });
    expect(values.formulaire).toBe("ZZTEST Contact");
    expect(values.date).toContain("UTC");
    expect(values.nom).toBe("ZZTEST");
    expect(values.reponses).toContain("- Nom : ZZTEST");
    expect(values.reponses).toContain("- Adresse e-mail : repondant@zztest.invalid");
    // Une clé de la réponse prime sur une réservée.
    expect(templateValues({ data: { formulaire: "Champ perso" }, formTitle: "Titre", submittedAt: new Date(), schema: zzSchema }).formulaire).toBe("Champ perso");
  });
});

// --- Livraisons à créer à la soumission -----------------------------------------------------------------

describe("mailDeliveriesFor", () => {
  it("confirmation + notification si le champ e-mail contient une adresse valide", () => {
    expect(mailDeliveriesFor({ emailSettings: zzSettings }, { email: "repondant@zztest.invalid" })).toEqual([
      { kind: "EMAIL_CONFIRMATION", targetUrl: MAIL_CONFIRMATION_TARGET },
      { kind: "EMAIL_ADMIN", targetUrl: MAIL_ADMIN_TARGET },
    ]);
  });

  it("destinataire vide ou invalide : aucune confirmation (la notification admin part quand même)", () => {
    expect(mailDeliveriesFor({ emailSettings: zzSettings }, { email: "" })).toEqual([
      { kind: "EMAIL_ADMIN", targetUrl: MAIL_ADMIN_TARGET },
    ]);
    expect(mailDeliveriesFor({ emailSettings: zzSettings }, {})).toEqual([{ kind: "EMAIL_ADMIN", targetUrl: MAIL_ADMIN_TARGET }]);
    expect(mailDeliveriesFor({ emailSettings: zzSettings }, { email: "pas-une-adresse" })).toEqual([
      { kind: "EMAIL_ADMIN", targetUrl: MAIL_ADMIN_TARGET },
    ]);
  });

  it("aucun réglage = aucune livraison e-mail", () => {
    expect(mailDeliveriesFor({ emailSettings: null }, { email: "repondant@zztest.invalid" })).toEqual([]);
    expect(mailDeliveriesFor({ emailSettings: "invalide" }, { email: "repondant@zztest.invalid" })).toEqual([]);
  });
});

// --- Requête vers le relais (aucun envoi réseau : fetch espionné, jamais appelé ici) ---------------------

describe("buildMailRequest", () => {
  it("confirmation : destinataire = champ e-mail désigné, sujet/modèle rendus, en-têtes relais", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const req = buildMailRequest(zzMailInput("EMAIL_CONFIRMATION"));
    expect(req).not.toBeNull();
    expect(req!.url).toBe(BREVO_SEND_EMAIL_URL);
    expect(req!.headers["api-key"]).toBe("ZZTEST-cle-brevo");
    expect(req!.headers["Idempotency-Key"]).toBe("idem-zztest");
    const body = JSON.parse(req!.body);
    expect(body.sender).toEqual({ name: "ZZTEST Forms", email: "ne-pas-repondre@zztest.invalid" });
    expect(body.to).toEqual([{ email: "repondant@zztest.invalid" }]);
    expect(body.subject).toBe("Confirmation de votre réponse — ZZTEST Contact");
    // Version texte : la valeur du répondant y est en clair (texte brut).
    expect(body.textContent).toContain('Bonjour ZZTEST <script>alert("xss")</script>');
    // Version HTML : la même valeur est échappée, jamais de HTML injecté.
    expect(body.htmlContent).toContain("&lt;script&gt;");
    expect(body.htmlContent).not.toContain("<script>");
    expect(body.htmlContent).toContain("<br>");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("notification admin : destinataire = adresse du réglage", () => {
    const req = buildMailRequest(zzMailInput("EMAIL_ADMIN"));
    const body = JSON.parse(req!.body);
    expect(body.to).toEqual([{ email: "admin@zztest.invalid" }]);
    expect(body.subject).toBe("Nouvelle réponse — ZZTEST Contact");
    expect(body.textContent).toContain("- Nom :");
  });

  // Notification avec PDF : réponse portant un mot de passe et un fichier déposé dans un champ protégé.
  function zzPdfBody(pdf: string, kind: "EMAIL_CONFIRMATION" | "EMAIL_ADMIN" = "EMAIL_ADMIN") {
    const input = zzMailInput(kind);
    input.form.emailSettings = { ...zzSettings, adminNotification: { ...zzSettings.adminNotification, pdf } };
    input.formVersion.schema = {
      components: [
        ...zzSchema.components,
        { key: "mdp", type: "password", label: "Mot de passe" },
        { key: "services", type: "selectboxes", label: "Services", values: [{ value: "seo", label: "Referencement" }] },
        { key: "piece", type: "file", label: "Pièce", protected: true },
        { key: "cv", type: "file", label: "CV" },
      ],
    };
    input.submission.data = { ...input.submission.data, mdp: "secret-mdp", services: { seo: true, pub: false } };
    const file = { mimeType: "application/pdf", sizeBytes: 2048 };
    input.submission.attachments = [
      { ...file, fileName: "identite-zztest.pdf", fieldKey: "piece" },
      { ...file, fileName: "cv-zztest.pdf", fieldKey: "cv" },
    ];
    return JSON.parse(buildMailRequest(input)!.body);
  }

  it("PDF joint : récapitulatif sans champ sensible, jamais d'appel réseau (Gotenberg ignoré)", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubEnv("GOTENBERG_URL", "https://api.brevo.com");
    const body = zzPdfBody("attachment");
    expect(body.attachment).toHaveLength(1);
    expect(body.attachment[0].name).toBe("reponse-zztest-contact-sub-zztest.pdf");
    const pdf = Buffer.from(body.attachment[0].content, "base64").toString("latin1");
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("repondant@zztest.invalid");
    expect(pdf).toContain("(Referencement)");
    expect(pdf).toContain("cv-zztest.pdf");
    expect(pdf).not.toMatch(/secret-mdp|identite-zztest/);
    expect(body.textContent).not.toContain("/admin/");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lien vers le PDF : route protégée de l'administration, sans jeton ni pièce jointe", () => {
    vi.stubEnv("FORMS_PUBLIC_URL", "https://forms.zztest.invalid/");
    const body = zzPdfBody("link");
    const url = "https://forms.zztest.invalid/admin/forms/form-zztest/submissions/sub-zztest/pdf";
    expect(body.attachment).toBeUndefined();
    expect(body.textContent.endsWith(url)).toBe(true);
    expect(body.htmlContent).toContain(`<a href="${url}">`);
  });

  it("lien sans adresse publique valide : la notification part et renvoie à l'administration", () => {
    for (const base of ["", "forms.zztest.invalid", "javascript:alert(1)", "https://u:p@forms.zztest.invalid"]) {
      vi.stubEnv("FORMS_PUBLIC_URL", base);
      const body = zzPdfBody("link");
      expect(body.textContent).toContain("à télécharger dans l'administration (référence sub-zztest)");
      expect(body.htmlContent).not.toContain("<a ");
    }
  });

  it("aucun PDF par défaut, ni jamais dans la confirmation au répondant", () => {
    vi.stubEnv("FORMS_PUBLIC_URL", "https://forms.zztest.invalid");
    for (const body of [zzPdfBody("none"), zzPdfBody("attachment", "EMAIL_CONFIRMATION"), zzPdfBody("link", "EMAIL_CONFIRMATION")]) {
      expect(body.attachment).toBeUndefined();
      expect(body.textContent).not.toContain("/admin/");
    }
  });

  it("nom d'expéditeur par défaut « Trameforms »", () => {
    vi.stubEnv("BREVO_SENDER_NAME", "");
    const req = buildMailRequest(zzMailInput("EMAIL_ADMIN"));
    expect(JSON.parse(req!.body).sender.name).toBe("Trameforms");
  });

  it("canal retiré des réglages entre-temps : null (aucun envoi)", () => {
    const input = zzMailInput("EMAIL_CONFIRMATION");
    input.form.emailSettings = { confirmation: null, adminNotification: zzSettings.adminNotification };
    expect(buildMailRequest(input)).toBeNull();
  });

  it("destinataire de confirmation vide ou invalide : erreur explicite (jamais d'envoi)", () => {
    const input = zzMailInput("EMAIL_CONFIRMATION");
    input.submission.data.email = "";
    expect(() => buildMailRequest(input)).toThrow(/aucune adresse valide/);
  });

  it("configuration du relais incomplète : erreur explicite, aucun secret dans le message", () => {
    vi.stubEnv("BREVO_API_KEY", "");
    expect(() => buildMailRequest(zzMailInput("EMAIL_ADMIN"))).toThrow(/BREVO_API_KEY/);
    vi.stubEnv("BREVO_API_KEY", "ZZTEST-cle-brevo");
    vi.stubEnv("BREVO_SENDER_EMAIL", "pas-une-adresse");
    expect(() => buildMailRequest(zzMailInput("EMAIL_ADMIN"))).toThrow(/BREVO_SENDER_EMAIL/);
  });

  it("mode saas : e-mails fermés (MailUnavailableError)", () => {
    mode = "saas";
    expect(() => buildMailRequest(zzMailInput("EMAIL_ADMIN"))).toThrow(MailUnavailableError);
  });

  it("mailRelayProblem : nomme ce qui manque, jamais une valeur ; null quand le relais est prêt", () => {
    const ready = {
      NODE_ENV: "production",
      BREVO_API_KEY: "ZZTEST-cle-brevo",
      BREVO_SENDER_EMAIL: "ne-pas-repondre@zztest.invalid",
      WEBHOOK_ALLOWED_HOSTS: "api.brevo.com",
    };
    expect(mailRelayProblem(ready)).toBeNull();
    expect(mailRelayProblem({ ...ready, BREVO_API_KEY: "" })).toContain("BREVO_API_KEY");
    expect(mailRelayProblem({ ...ready, BREVO_SENDER_EMAIL: "invalide" })).toContain("BREVO_SENDER_EMAIL");
    const blocked = mailRelayProblem({ ...ready, WEBHOOK_ALLOWED_HOSTS: "n8n.zztest.invalid" });
    expect(blocked).toContain("WEBHOOK_ALLOWED_HOSTS");
    expect(blocked).not.toContain("ZZTEST-cle-brevo");
    mode = "saas";
    expect(mailRelayProblem(ready)).toContain("pas disponibles");
  });

  it("mailRelayConfig : expéditeur invalide = null", () => {
    expect(mailRelayConfig({ BREVO_SENDER_EMAIL: "invalide" }).senderEmail).toBeNull();
    expect(mailRelayConfig({ BREVO_API_KEY: "k", BREVO_SENDER_EMAIL: "ok@zztest.invalid" }).senderEmail).toBe("ok@zztest.invalid");
  });
});

// --- Intégration outbox : livraison e-mail envoyée / échec non bloquant ---------------------------------

const ctx: TenantContext = { workspaceId: "ws-zztest", mode: "self-hosted", actor: { type: "system" } };

describe("outbox : livraisons e-mail", () => {
  it("buildRequest branche une livraison e-mail vers le relais Brevo (via mail)", () => {
    const built = buildRequest(zzMailDelivery("EMAIL_CONFIRMATION") as never);
    expect(built?.via).toBe("mail");
    expect(built?.via === "mail" && built.request.url).toBe(BREVO_SEND_EMAIL_URL);
  });

  it("une livraison sans kind (historique) reste un webhook", () => {
    const legacy = zzMailDelivery("EMAIL_CONFIRMATION") as Record<string, unknown>;
    delete legacy.kind;
    legacy.targetUrl = "https://n8n.zztest.invalid/webhook/zztest";
    const built = buildRequest(legacy as never);
    expect(built?.via).toBe("legacy");
  });

  it("envoi réussi : DELIVERED, requête signée vers api.brevo.com (fetch simulé, aucun réseau réel)", async () => {
    const fetchMock = vi.fn(async () => ({ status: 201, ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    delivery.updateMany.mockResolvedValue({ count: 1 });
    delivery.findFirstOrThrow.mockResolvedValue(zzMailDelivery("EMAIL_CONFIRMATION"));
    delivery.update.mockResolvedValue({});

    expect(await deliver(ctx, "del-zztest")).toBe("DELIVERED");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, { headers: Record<string, string>; body: string }];
    expect(String(url)).toBe(BREVO_SEND_EMAIL_URL);
    expect(init.headers["api-key"]).toBe("ZZTEST-cle-brevo");
    expect(JSON.parse(init.body).to).toEqual([{ email: "repondant@zztest.invalid" }]);
    expect(delivery.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ status: "DELIVERED", responseCode: 201 }) }),
    );
  });

  it("échec du relais : non bloquant — la livraison reste PENDING avec l'erreur consignée, aucun throw", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("réseau ZZTEST coupé");
    });
    vi.stubGlobal("fetch", fetchMock);
    delivery.updateMany.mockResolvedValue({ count: 1 });
    delivery.findFirstOrThrow.mockResolvedValue(zzMailDelivery("EMAIL_ADMIN"));
    delivery.update.mockResolvedValue({});

    await expect(deliver(ctx, "del-zztest")).resolves.toBe("PENDING");
    expect(delivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PENDING", lastError: expect.stringContaining("réseau ZZTEST coupé") }),
      }),
    );
  });

  it("destinataire vide à l'envoi : échec explicite consigné (jamais d'envoi, jamais de throw)", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const row = zzMailDelivery("EMAIL_CONFIRMATION");
    row.submission.data.email = "";
    delivery.updateMany.mockResolvedValue({ count: 1 });
    delivery.findFirstOrThrow.mockResolvedValue(row);
    delivery.update.mockResolvedValue({});

    await expect(deliver(ctx, "del-zztest")).resolves.toBe("PENDING");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(delivery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ lastError: expect.stringContaining("aucune adresse valide") }),
      }),
    );
  });
});
