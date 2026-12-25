import { describe, expect, it } from "vitest";
import {
  abandonFunnel,
  completionByWindow,
  completionRate,
  formatDuration,
  medianFillSeconds,
  statsToCsv,
  wizardPageTitles,
  type TimedVisit,
} from "./dashboard";

describe("completionRate", () => {
  it("porte toujours sa base, jamais un taux nu", () => {
    expect(completionRate(310, 42)).toEqual({ rate: 42 / 310, label: "42 envois sur 310 démarrages" });
  });

  it("accorde chaque nombre séparément au singulier", () => {
    expect(completionRate(2, 1).label).toBe("1 envoi sur 2 démarrages");
    expect(completionRate(1, 1).label).toBe("1 envoi sur 1 démarrage");
  });

  it("reste nul (pas NaN) quand aucun démarrage", () => {
    expect(completionRate(0, 0)).toEqual({ rate: null, label: "0 envoi sur 0 démarrage" });
  });
});

describe("abandonFunnel", () => {
  // 310 visites : 96 s'arrêtent page 1, 88 page 2, 61 page 3, 23 page 4, 42 envoient.
  const visits = [
    ...Array.from({ length: 96 }, () => ({ maxPage: 0, pageCount: 4, submitted: false })),
    ...Array.from({ length: 88 }, () => ({ maxPage: 1, pageCount: 4, submitted: false })),
    ...Array.from({ length: 61 }, () => ({ maxPage: 2, pageCount: 4, submitted: false })),
    ...Array.from({ length: 23 }, () => ({ maxPage: 3, pageCount: 4, submitted: false })),
    ...Array.from({ length: 42 }, () => ({ maxPage: 3, pageCount: 4, submitted: true })),
  ];

  it("reconstruit l'éventail d'abandons de la maquette", () => {
    const labels = ["Le répondant", "Vos coordonnées", "Votre inscription"];
    const funnel = abandonFunnel(visits, labels);
    expect(funnel).toHaveLength(4);
    expect(funnel[0]).toMatchObject({ page: 1, label: "Le répondant", arrivals: 310, abandons: 96 });
    expect(funnel[1]).toMatchObject({ page: 2, arrivals: 214, abandons: 88 });
    expect(funnel[2]).toMatchObject({ page: 3, arrivals: 126, abandons: 61 });
    expect(funnel[3]).toMatchObject({ page: 4, label: "Envoi", arrivals: 65, abandons: 23 });
  });

  it("ne produit aucun palier sans visite", () => {
    expect(abandonFunnel([])).toEqual([]);
  });

  it("ne divise jamais par zéro", () => {
    const funnel = abandonFunnel([{ maxPage: 1, pageCount: 2, submitted: false }]);
    expect(funnel[0].share).toBe(0);
  });

  it("porte la rétention de chaque palier (arrivées / démarrages)", () => {
    const funnel = abandonFunnel(visits);
    expect(funnel[0].retention).toBe(1);
    expect(funnel[3].retention).toBeCloseTo(65 / 310);
  });
});

describe("wizardPageTitles", () => {
  it("lit les titres des pages (panels) d'un schéma wizard", () => {
    const schema = {
      display: "wizard",
      components: [
        { type: "panel", title: "Le répondant" },
        { type: "panel", label: "Vos coordonnées" },
        { type: "textfield", key: "nom", input: true, label: "Nom" },
      ],
    };
    expect(wizardPageTitles(schema)).toEqual(["Le répondant", "Vos coordonnées"]);
  });

  it("reste vide pour un formulaire simple (sans panel)", () => {
    expect(wizardPageTitles({ display: "form", components: [] })).toEqual([]);
  });
});

// --- V2.4 : fenêtres 7/30/90 j, temps médian de remplissage, export CSV agrégé ---

const NOW = new Date("2027-01-31T12:00:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 3_600_000);
const timed = (daysAgoCreated: number, fillSeconds: number, submitted: boolean): TimedVisit => ({
  maxPage: 1,
  pageCount: 2,
  submitted,
  createdAt: daysAgo(daysAgoCreated),
  updatedAt: new Date(daysAgo(daysAgoCreated).getTime() + fillSeconds * 1000),
});

describe("completionByWindow", () => {
  // 10 démarrages il y a 3 j (2 envoyés), 20 il y a 20 j (5 envoyés), 30 il y a 80 j (10 envoyés).
  const visits: TimedVisit[] = [
    ...Array.from({ length: 10 }, (_, i) => timed(3, 120, i < 2)),
    ...Array.from({ length: 20 }, (_, i) => timed(20, 240, i < 5)),
    ...Array.from({ length: 30 }, (_, i) => timed(80, 360, i < 10)),
  ];

  it("calcule un taux par fenêtre, en cohorte de démarrages", () => {
    const windows = completionByWindow(visits, NOW);
    expect(windows.map((w) => w.days)).toEqual([7, 30, 90]);
    expect(windows[0]).toMatchObject({ days: 7, starts: 10, submits: 2, windowLabel: "7 derniers jours" });
    expect(windows[0].completion).toEqual({ rate: 0.2, label: "2 envois sur 10 démarrages" });
    expect(windows[1]).toMatchObject({ starts: 30, submits: 7 });
    expect(windows[1].completion.rate).toBeCloseTo(7 / 30);
    expect(windows[2]).toMatchObject({ starts: 60, submits: 17 });
  });

  it("garde un taux nul (pas NaN) quand la fenêtre est vide", () => {
    const windows = completionByWindow([], NOW);
    expect(windows[0].completion).toEqual({ rate: null, label: "0 envoi sur 0 démarrage" });
  });

  it("compte un parcours dans la fenêtre de sa création, même envoyé plus tard", () => {
    const late = [timed(10, 0, false)];
    late[0] = { ...late[0], submitted: true, updatedAt: daysAgo(1) };
    const windows = completionByWindow(late, NOW);
    expect(windows[1]).toMatchObject({ starts: 1, submits: 1 }); // 30 j, pas 7 j
    expect(windows[0]).toMatchObject({ starts: 0, submits: 0 });
  });
});

describe("medianFillSeconds", () => {
  it("prend la médiane des parcours envoyés (effectif impair)", () => {
    expect(medianFillSeconds([timed(3, 300, true), timed(3, 100, true), timed(3, 200, true)])).toBe(200);
  });

  it("moyenne les deux durées centrales (effectif pair)", () => {
    expect(medianFillSeconds([timed(3, 400, true), timed(3, 100, true), timed(3, 300, true), timed(3, 200, true)])).toBe(250);
  });

  it("ignore les parcours non envoyés et écarte une durée négative (désordre)", () => {
    expect(medianFillSeconds([timed(3, 100, false), timed(3, -5, true), timed(3, 50, true)])).toBe(50);
  });

  it("vaut null sans aucun envoi", () => {
    expect(medianFillSeconds([timed(3, 100, false)])).toBeNull();
    expect(medianFillSeconds([])).toBeNull();
  });
});

describe("formatDuration", () => {
  it("formate en français", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(45)).toBe("45 s");
    expect(formatDuration(60)).toBe("1 min");
    expect(formatDuration(252)).toBe("4 min 12 s");
    expect(formatDuration(3600)).toBe("1 h 00 min");
    expect(formatDuration(3661)).toBe("1 h 01 min");
  });
});

describe("statsToCsv", () => {
  const visits: TimedVisit[] = [
    timed(2, 200, true),
    timed(5, 400, true),
    timed(40, 0, false),
    // Une propriété personnelles éventuelle ne doit JAMAIS transparaître dans le CSV.
    { ...timed(6, 0, false), visitorKey: "cle-secrete-123" } as TimedVisit,
  ];
  const input = {
    formTitle: 'Devis "été", 2027',
    generatedAt: NOW,
    retentionDays: 90,
    windows: completionByWindow(visits, NOW),
    funnel: abandonFunnel(visits, ["Le répondant", "=SOMME(A1)"]),
    medianFillSeconds: medianFillSeconds(visits),
  };

  it("produit un CSV avec BOM, CRLF et les sections agrégées", () => {
    const csv = statsToCsv(input);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain("\r\n");
    // Aucun saut de ligne nu : uniquement des CRLF.
    expect(csv.replaceAll("\r\n", "")).not.toContain("\n");
    expect(csv).toContain('Rapport de statistiques agrégé');
    expect(csv).toContain('"Devis ""été"", 2027"');
    expect(csv).toContain("Rétention des visites,90 jours");
    expect(csv).toContain("Fenêtre,Démarrages,Envois complets,Taux de complétion");
    expect(csv).toContain("7 derniers jours,3,2,0.6667");
    expect(csv).toContain("30 derniers jours,3,2,0.6667");
    expect(csv).toContain("90 derniers jours,4,2,0.5000");
    expect(csv).toContain("Temps médian de remplissage (secondes),300");
    expect(csv).toContain("Page,Arrivées,Abandons,Part des abandons,Part des démarrages");
  });

  it("échappe les libellés contenant virgule ou guillemets, et neutralise une formule en tête", () => {
    const csv = statsToCsv(input);
    // Le palier « 2 · =SOMME(A1) » n'est pas une formule (préfixé par « 2 · ») : cellule telle quelle.
    expect(csv).toContain("2 · =SOMME(A1)");
    // Un titre commençant par « = » est neutralisé par une apostrophe (anti-injection CSV).
    const formula = statsToCsv({ ...input, formTitle: "=1+1" });
    expect(formula).toContain("Formulaire,'=1+1");
  });

  it("n'exporte aucune donnée par visiteur (zéro PII)", () => {
    const csv = statsToCsv(input);
    expect(csv).not.toContain("visitorKey");
    expect(csv).not.toContain("cle-secrete-123");
    // Une ligne par fenêtre + une par palier, jamais une par visite (4 visites en entrée).
    const lines = csv.slice(1).split("\r\n").filter((l) => l.length > 0);
    expect(lines).toHaveLength(4 + 1 + 3 + 1 + 1 + input.funnel.length);
  });

  it("laisse la cellule vide quand la médiane ou le taux est indisponible", () => {
    const csv = statsToCsv({ ...input, windows: completionByWindow([], NOW), medianFillSeconds: null });
    expect(csv).toContain("7 derniers jours,0,0,");
    expect(csv).toContain("Temps médian de remplissage (secondes),\r\n");
  });
});
