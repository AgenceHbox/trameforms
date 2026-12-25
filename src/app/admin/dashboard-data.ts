// Données du tableau de bord « /admin » (Phase 3, lot 3, piste C « Gazette ») : indicateurs du mois
// courant et filtrage/tri de la liste des formulaires, rejoués côté navigateur à chaque frappe
// (maquette piste-c-gazette/dashboard.html, structure UX §2 et §5). Fonctions pures, sans base :
// testables et partagées entre le serveur (indicateurs) et l'îlot client (liste).
//
// Règle d'or de la charte, reprise de src/lib/dashboard.ts : jamais un taux sans sa base
// (« 42 envois sur 310 démarrages », pas « 13,5 % » seul).

import { completionRate, type Completion } from "@/lib/dashboard";

export type FormStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

/** Libellés visibles des états (vocabulaire de la plateforme, structure UX §1). */
export const FORM_STATUS_LABEL: Record<FormStatus, string> = {
  DRAFT: "Brouillon",
  PUBLISHED: "Publié",
  ARCHIVED: "Archivé",
};

/** Une ligne de la liste des formulaires, sérialisée pour l'îlot client (dates en ISO). */
export type DashboardFormRow = {
  id: string;
  title: string;
  slug: string;
  status: FormStatus;
  /** Version brouillon en cours, null si la dernière version est publiée. */
  draftVersion: number | null;
  submissionsCount: number;
  /** Dernière réponse reçue (ISO), null si aucune. */
  lastSubmissionAt: string | null;
  updatedAt: string;
  /** Réponses dont au moins une transmission a échoué (à relancer). */
  failedDeliveries: number;
  /** Complétion du mois courant ; null si le formulaire n'a aucun démarrage ce mois-ci. */
  completion: Completion | null;
};

export type StatusFilter = "tous" | "publie" | "brouillon" | "ferme";
export type SortKey = "activite" | "reponses" | "nom";

export type ListQuery = { q: string; status: StatusFilter; sort: SortKey };

/** L'identifiant n'est affiché que s'il dit autre chose que le nom. */
export function slugAddsInfo(row: Pick<DashboardFormRow, "title" | "slug">): boolean {
  return row.title.trim().toLowerCase() !== row.slug.toLowerCase();
}

/** Pastilles d'état d'une ligne ; un brouillon jamais publié n'en a qu'une (« Brouillon v1 »). */
export function statusBadges(row: Pick<DashboardFormRow, "status" | "draftVersion">): Array<{ tone: string; label: string }> {
  const draft = row.draftVersion === null ? "" : ` v${row.draftVersion}`;
  if (row.status === "DRAFT") return [{ tone: "draft", label: `${FORM_STATUS_LABEL.DRAFT}${draft}` }];
  const badges = [{ tone: row.status.toLowerCase(), label: FORM_STATUS_LABEL[row.status] }];
  if (draft) badges.push({ tone: "draft", label: `Brouillon${draft}` });
  return badges;
}

/** Normalise pour la recherche : minuscules et sans accents (« sejour » trouve « Séjour »). */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Filtre (recherche sur le titre et l'identifiant, statut) puis trie la liste. */
export function filterAndSortForms(rows: DashboardFormRow[], query: ListQuery): DashboardFormRow[] {
  const needle = normalizeSearch(query.q.trim());
  const filtered = rows.filter((row) => {
    if (query.status === "publie" && row.status !== "PUBLISHED") return false;
    if (query.status === "brouillon" && row.status !== "DRAFT") return false;
    if (query.status === "ferme" && row.status !== "ARCHIVED") return false;
    if (!needle) return true;
    return normalizeSearch(row.title).includes(needle) || normalizeSearch(row.slug).includes(needle);
  });
  const sorted = [...filtered];
  if (query.sort === "reponses") {
    sorted.sort((a, b) => b.submissionsCount - a.submissionsCount || b.updatedAt.localeCompare(a.updatedAt));
  } else if (query.sort === "nom") {
    sorted.sort((a, b) => a.title.localeCompare(b.title, "fr"));
  } else {
    // « Dernière activité » : le tri par défaut, comme la requête serveur (updatedAt desc).
    sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return sorted;
}

/** Début du mois courant en UTC : borne des indicateurs « ce mois-ci ». */
export function startOfMonthUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Groupe de visites agrémenté par (formulaire, envoi envoyé ou non) — sortie de groupBy Prisma. */
export type VisitGroup = { formId: string; submitted: boolean; count: number };

export type DashboardKpis = {
  /** Réponses reçues depuis le début du mois. */
  monthSubmissions: number;
  /** Complétion du mois, toutes formes confondues (jamais sans sa base). */
  completion: Completion;
  published: number;
  drafts: number;
  archived: number;
  total: number;
  /** Réponses à relancer : au moins une transmission en échec. */
  failedTotal: number;
  /** Complétion du mois par formulaire (absent du map : aucun démarrage ce mois-ci). */
  completionByForm: Map<string, Completion>;
};

/**
 * Agrège les indicateurs du mois. `visitGroups` vient de
 * `formVisit.groupBy({ by: ["formId", "submitted"], _count: { _all: true } })` : au plus deux
 * lignes par formulaire, quel que soit le volume de visites.
 */
export function computeDashboardKpis(input: {
  forms: Array<{ status: FormStatus }>;
  monthSubmissions: number;
  visitGroups: VisitGroup[];
  failedTotal: number;
}): DashboardKpis {
  let starts = 0;
  let submits = 0;
  const byForm = new Map<string, { starts: number; submits: number }>();
  for (const group of input.visitGroups) {
    starts += group.count;
    if (group.submitted) submits += group.count;
    const row = byForm.get(group.formId) ?? { starts: 0, submits: 0 };
    row.starts += group.count;
    if (group.submitted) row.submits += group.count;
    byForm.set(group.formId, row);
  }
  const completionByForm = new Map<string, Completion>();
  for (const [formId, row] of byForm) {
    completionByForm.set(formId, completionRate(row.starts, row.submits));
  }
  return {
    monthSubmissions: input.monthSubmissions,
    completion: completionRate(starts, submits),
    published: input.forms.filter((f) => f.status === "PUBLISHED").length,
    drafts: input.forms.filter((f) => f.status === "DRAFT").length,
    archived: input.forms.filter((f) => f.status === "ARCHIVED").length,
    total: input.forms.length,
    failedTotal: input.failedTotal,
    completionByForm,
  };
}
