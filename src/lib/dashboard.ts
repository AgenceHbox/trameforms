// Tableau de bord d'un formulaire (maquette 05-tableau-de-bord.html, V2.4) : vues, taux de
// complétion avec sa base par fenêtre (7/30/90 j), abandons par page, temps médian de remplissage
// et export CSV agrégé. Fonctions pures sur les visites — jamais de calcul de taux sans sa base
// (la règle d'or de la charte : « 42 envois sur 310 démarrages », pas « 13,5 % » seul) et jamais
// de donnée par visiteur dans le CSV (zéro PII : pas de visitorKey, pas d'horodatage individuel).

import { csvEscape } from "./submissions-view";

export type VisitRow = {
  // Page la plus loin atteinte (0 = première question). Un visiteur qui n'a jamais dépassé la
  // première question vaut maxPage = 0.
  maxPage: number;
  // Nombre total de pages du formulaire à son dernier passage (pour borner la frise).
  pageCount: number;
  // Vrai quand la réponse a été envoyée (un « envoi complet »).
  submitted: boolean;
};

export type Completion = { rate: number | null; label: string };

export function completionRate(starts: number, submits: number): Completion {
  const rate = starts > 0 ? submits / starts : null;
  // En français, 0 et 1 sont au singulier.
  const s = (n: number) => (n > 1 ? "s" : "");
  return { rate, label: `${submits} envoi${s(submits)} sur ${starts} démarrage${s(starts)}` };
}

export type FunnelRow = {
  page: number; // 1-based, affiché « 1 · Le répondant »
  label: string;
  arrivals: number; // personnes arrivées sur cette page
  abandons: number; // personnes parties depuis cette page sans envoyer
  share: number; // abandons / arrivées (0..1)
  retention: number; // arrivées / démarrages (0..1) : la hauteur de l'entonnoir
};

// Éventail des abandons par page. `pageLabels` fournit le titre de chaque page (wizard) ; le dernier
// palier est « Envoi ». Un abandon se compte quand la personne n'est pas allée plus loin ni n'a envoyé.
export function abandonFunnel(visits: VisitRow[], pageLabels: string[] = []): FunnelRow[] {
  if (visits.length === 0) return [];

  const maxPage = visits.reduce((last, v) => Math.max(last, v.maxPage, v.pageCount - 1), 0);
  const starts = visits.length;
  const rows: FunnelRow[] = [];
  for (let p = 0; p <= maxPage; p++) {
    const arrivals = visits.filter((v) => v.maxPage >= p).length;
    const abandons = visits.filter((v) => v.maxPage === p && !v.submitted).length;
    const isLast = p === maxPage;
    rows.push({
      page: p + 1,
      label: pageLabels[p] ?? (isLast ? "Envoi" : `Page ${p + 1}`),
      arrivals,
      abandons,
      share: arrivals > 0 ? abandons / arrivals : 0,
      retention: starts > 0 ? arrivals / starts : 0,
    });
  }
  return rows;
}

// Titre des pages d'un schéma « wizard » (dans l'ordre), pour alimenter le libellé de chaque palier.
export function wizardPageTitles(schema: object): string[] {
  const components = (schema as { components?: unknown[] }).components ?? [];
  const titles: string[] = [];
  for (const c of components) {
    if (!c || typeof c !== "object") continue;
    const comp = c as { type?: unknown; label?: unknown; title?: unknown };
    if (comp.type !== "panel") continue;
    const label = typeof comp.label === "string" && comp.label.trim() ? comp.label.trim() : null;
    const title = typeof comp.title === "string" && comp.title.trim() ? comp.title.trim() : null;
    if (label ?? title) titles.push((label ?? title) as string);
  }
  return titles;
}

// --- V2.4 : fenêtres glissantes, temps de remplissage, export CSV agrégé ---

// Une visite datée : les agrégations par fenêtre et le temps de remplissage lisent createdAt/updatedAt.
export type TimedVisit = VisitRow & { createdAt: Date; updatedAt: Date };

// Fenêtres d'observation du tableau de bord, en jours. 90 jours = rétention des visites (purge) :
// la plus grande fenêtre couvre donc toutes les visites conservées.
export const DASHBOARD_WINDOWS = [7, 30, 90] as const;

export type WindowCompletion = {
  days: number;
  windowLabel: string; // « 7 derniers jours »
  starts: number;
  submits: number;
  completion: Completion; // taux + sa base (« 2 envois sur 10 démarrages »)
};

// Taux de complétion par fenêtre glissante, en cohorte de démarrages : une visite compte dans la
// fenêtre de sa création (createdAt), qu'elle ait abouti ou non pendant la fenêtre.
export function completionByWindow(visits: TimedVisit[], now: Date = new Date()): WindowCompletion[] {
  return DASHBOARD_WINDOWS.map((days) => {
    const cutoff = new Date(now.getTime() - days * 24 * 3_600_000);
    const cohort = visits.filter((v) => v.createdAt >= cutoff);
    const starts = cohort.length;
    const submits = cohort.filter((v) => v.submitted).length;
    return {
      days,
      windowLabel: `${days} derniers jours`,
      starts,
      submits,
      completion: completionRate(starts, submits),
    };
  });
}

// Temps médian de remplissage en secondes : durée entre le premier passage du parcours (createdAt)
// et son dernier événement connu (updatedAt, renseigné à l'envoi pour un parcours abouti). Seuls
// les parcours envoyés comptent ; une durée négative (événements reçus dans le désordre) est écartée.
// La médiane est robuste aux parcours anormalement longs.
export function medianFillSeconds(visits: TimedVisit[]): number | null {
  const durations = visits
    .filter((v) => v.submitted)
    .map((v) => (v.updatedAt.getTime() - v.createdAt.getTime()) / 1000)
    .filter((d) => d >= 0)
    .sort((a, b) => a - b);
  if (durations.length === 0) return null;
  const mid = Math.floor(durations.length / 2);
  return durations.length % 2 ? durations[mid] : (durations[mid - 1] + durations[mid]) / 2;
}

// Durée lisible en français : « 45 s », « 4 min 12 s », « 1 h 02 min ».
export function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null || !Number.isFinite(totalSeconds)) return "—";
  const s = Math.round(totalSeconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m} min ${rem} s` : `${m} min`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h} h ${String(mm).padStart(2, "0")} min`;
}

export type DashboardCsvInput = {
  formTitle: string;
  generatedAt: Date;
  retentionDays: number; // rappel de la purge des visites, ex. 90
  windows: WindowCompletion[];
  funnel: FunnelRow[];
  medianFillSeconds: number | null;
};

// Export CSV agrégé du tableau de bord : uniquement des compteurs par fenêtre et par page — jamais
// de ligne par visiteur (pas de visitorKey, pas d'horodatage individuel, aucune donnée personnelle).
// Même échappement RFC 4180 que l'export des réponses, BOM + CRLF pour Excel en français.
export function statsToCsv(input: DashboardCsvInput): string {
  const rows: string[][] = [
    ["Rapport de statistiques agrégé"],
    ["Formulaire", input.formTitle],
    ["Généré le", input.generatedAt.toISOString()],
    ["Rétention des visites", `${input.retentionDays} jours`],
    [],
    ["Fenêtre", "Démarrages", "Envois complets", "Taux de complétion"],
    ...input.windows.map((w) => [
      w.windowLabel,
      String(w.starts),
      String(w.submits),
      w.completion.rate === null ? "" : w.completion.rate.toFixed(4),
    ]),
    [],
    ["Temps médian de remplissage (secondes)", input.medianFillSeconds === null ? "" : String(Math.round(input.medianFillSeconds))],
    [],
    ["Page", "Arrivées", "Abandons", "Part des abandons", "Part des démarrages"],
    ...input.funnel.map((row) => [
      `${row.page} · ${row.label}`,
      String(row.arrivals),
      String(row.abandons),
      row.arrivals > 0 ? row.share.toFixed(4) : "0",
      row.retention.toFixed(4),
    ]),
  ];
  return `﻿${rows.map((cells) => cells.map(csvEscape).join(",")).join("\r\n")}`;
}
