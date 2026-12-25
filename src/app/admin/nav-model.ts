// Navigation d'administration en sept entrées (structure UX de la refonte, § 1) : Formulaires, Réponses,
// Analytique, Widgets, Intégrations, Apparence, Réglages. Fonction pure : le serveur (shell.tsx) construit le
// modèle à partir des droits can() — mêmes conditions et mêmes adresses qu'avant —, le client résout
// l'entrée courante depuis le chemin (usePathname). Réponses a deux visages : la vue transverse de
// l'espace (submissionsHome, lot 3) hors formulaire ouvert, la boîte de réception du formulaire sinon ;
// Analytique et Apparence vivent DANS un formulaire : hors formulaire, l'entrée est inerte et dit
// pourquoi (jamais un lien mort silencieux).

export type NavLink = { href: string; label: string };

export type NavModel = {
  /** Racine de l'espace : liste des formulaires (`/admin` ou `/admin/w/<slug>`). */
  home: string;
  /** Vue transverse des réponses de l'espace (`/admin/submissions` ou `/admin/w/<slug>/submissions`). */
  submissionsHome: string;
  /** Bibliothèque de widgets (`/admin/widgets` ou `/admin/w/<slug>/widgets`). */
  widgetsHome: string;
  /** Les pages d'un formulaire (réponses, tableau de bord) existent pour ce rôle. */
  showSubmissions: boolean;
  /** Le thème des formulaires est modifiable par ce rôle (`theme:manage`). */
  showAppearance: boolean;
  /** Sous-pages visibles pour ce rôle ; une section vide disparaît. */
  integrations: NavLink[];
  settings: NavLink[];
};

export type NavKey = "forms" | "submissions" | "analytics" | "widgets" | "integrations" | "appearance" | "settings";

export type NavEntry = {
  key: NavKey;
  label: string;
  /** Absent : entrée inerte (il faut d'abord ouvrir un formulaire). */
  href?: string;
  /** « page » : l'adresse même de l'entrée ; « true » : une page de sa section. */
  current?: "page" | "true";
  /** Explication lue par tous quand l'entrée est inerte. */
  hint?: string;
};

export type NavSection = { label: string; items: Array<NavLink & { current: boolean }> };

const FORM_HINT = "Ouvrez d'abord un formulaire";

/** Identifiant du formulaire ouvert, si le chemin est une page de formulaire (hors création). */
export function formIdFromPath(pathname: string, home: string): string | null {
  const prefix = `${home}/forms/`;
  if (!pathname.startsWith(prefix)) return null;
  const id = pathname.slice(prefix.length).split("/")[0];
  return id && id !== "new" ? id : null;
}

function inSection(pathname: string, items: NavLink[]): boolean {
  return items.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

export function resolveNav(pathname: string, model: NavModel): { entries: NavEntry[]; section: NavSection | null } {
  const { home } = model;
  const formId = formIdFromPath(pathname, home);
  const formBase = formId ? `${home}/forms/${formId}` : null;
  const onSubmissions = formBase !== null && pathname.startsWith(`${formBase}/submissions`);
  const onTransverse = pathname === model.submissionsHome || pathname.startsWith(`${model.submissionsHome}/`);
  const onAnalytics = formBase !== null && pathname.startsWith(`${formBase}/dashboard`);
  const onForms = pathname === home || (pathname.startsWith(`${home}/forms`) && !onSubmissions && !onAnalytics);

  const entries: NavEntry[] = [
    { key: "forms", label: "Formulaires", href: home, current: pathname === home ? "page" : onForms ? "true" : undefined },
  ];

  if (model.showSubmissions) {
    entries.push(
      formBase
        ? { key: "submissions", label: "Réponses", href: `${formBase}/submissions`, current: onSubmissions ? (pathname === `${formBase}/submissions` ? "page" : "true") : undefined }
        : {
            key: "submissions",
            label: "Réponses",
            href: model.submissionsHome,
            current: onTransverse ? (pathname === model.submissionsHome ? "page" : "true") : undefined,
          },
      formBase
        ? { key: "analytics", label: "Analytique", href: `${formBase}/dashboard`, current: onAnalytics ? "page" : undefined }
        : { key: "analytics", label: "Analytique", hint: FORM_HINT },
    );
  }

  const { widgetsHome } = model;
  entries.push({
    key: "widgets",
    label: "Widgets",
    href: widgetsHome,
    current: pathname === widgetsHome ? "page" : pathname.startsWith(`${widgetsHome}/`) ? "true" : undefined,
  });

  let section: NavSection | null = null;
  const pushSection = (key: NavKey, label: string, items: NavLink[]) => {
    if (items.length === 0) return;
    const current = inSection(pathname, items);
    entries.push({ key, label, href: items[0].href, current: current ? (pathname === items[0].href ? "page" : "true") : undefined });
    if (current) section = { label, items: items.map((item) => ({ ...item, current: pathname === item.href })) };
  };

  pushSection("integrations", "Intégrations", model.integrations);
  if (model.showAppearance) {
    entries.push(
      formBase
        ? // Le ThemeEditor (#apparence) n'est monté qu'à l'étape Réglages de la page du formulaire.
          { key: "appearance", label: "Apparence", href: `${formBase}?step=settings#apparence` }
        : { key: "appearance", label: "Apparence", hint: FORM_HINT },
    );
  }
  pushSection("settings", "Réglages", model.settings);

  return { entries, section };
}
