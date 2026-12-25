// Mode « une question par écran » de la page publique (Trameforms 2027, I5) — logique sans DOM.
//
// Le formulaire est rendu par Formio tel quel (display « form ») : mêmes composants, mêmes
// widgets, mêmes conditions, même validation et mêmes données qu'en mode classique. Ce module
// découpe l'arbre des composants rendus en ÉCRANS et décide lesquels masquer :
//
// - les conteneurs de mise en page (panneau, groupe de champs, encadré) et les étapes d'un wizard
//   sont « aplatis » : leurs questions deviennent des écrans, leur titre nomme l'étape dans la
//   progression (« Question 3 sur 9 · Vos coordonnées ») ;
// - tout autre composant est UN écran : un champ, un widget (adresse, carte, signature, dépôt de
//   fichier…), mais aussi un groupe qui forme une seule question (colonnes nom + prénom,
//   conteneur, tableau de lignes) ;
// - un texte (contenu, HTML) accompagne la question qui le suit dans le même conteneur, ou la
//   précédente s'il clôt le conteneur ;
// - un écran est sauté quand sa question est masquée (condition Formio, y compris celle d'un
//   conteneur parent) : la visibilité est lue sur l'instance, jamais recalculée ici ;
// - les boutons du schéma (Envoyer) restent masqués : la navigation est celle du mode.
//
// Le masquage passe par une feuille de style ciblant l'id des composants (stable quand Formio
// redessine un composant), jamais par une modification du DOM de Formio.

import { isStaticLibraryComponent } from "@/lib/widgets/library";

export type MonoComponent = {
  type?: unknown;
  key?: unknown;
  label?: unknown;
  title?: unknown;
  legend?: unknown;
  hidden?: unknown;
  hideLabel?: unknown;
  input?: unknown;
  validate?: { required?: unknown } | null;
  components?: unknown;
  columns?: unknown;
  rows?: unknown;
};

// Forme minimale d'une instance Formio (Webform.components et NestedComponent.components).
export type MonoInstance = {
  id: string;
  visible?: boolean;
  component: MonoComponent;
  components?: MonoInstance[];
};

export type Screen = {
  // Identité stable d'un rendu à l'autre : clé de la question (sinon id de l'instance).
  key: string;
  // Composants affichés ensemble : textes d'accompagnement + la question.
  roots: MonoInstance[];
  // La question de l'écran (null : écran fait uniquement de texte).
  question: MonoInstance | null;
  // Nom de l'étape (titre du conteneur le plus proche), null sans titre utile.
  group: string | null;
  // Conteneurs aplatis à garder affichés pour cet écran.
  containers: string[];
};

export type ScreenModel = {
  screens: Screen[];
  // Tous les conteneurs aplatis (masqués s'ils ne portent pas l'écran courant).
  containers: string[];
  // Composants jamais affichés dans ce mode (boutons du schéma).
  extras: string[];
};

const FLATTENED = new Set(["panel", "fieldset", "well"]);
const TEXT = new Set(["content", "htmlelement"]);
// Composants sans libellé de question : le titre de l'écran vient alors de l'étape.
const UNLABELLED = new Set(["columns", "table", "tabs", "checkbox", "content", "htmlelement"]);
// Groupes qui portent leurs propres sous-champs : jamais « (facultatif) » sur le groupe entier.
const GROUPS = new Set(["container", "datagrid", "editgrid", "datamap", "tree", "address", "day"]);
// Titres par défaut de Formio et de l'import Jotform : ne nomment rien pour le répondant.
const DEFAULT_TITLES = /^(panel|panneau|fieldset|page\s*\d*|étape\s*\d*|saut de page|columns|table)$/i;

const typeOf = (instance: MonoInstance) => (typeof instance.component.type === "string" ? instance.component.type : "");

// Entités nommées courantes des libellés importés (Jotform écrit souvent « &eacute; »).
const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", agrave: "à", acirc: "â", ccedil: "ç",
  icirc: "î", iuml: "ï", ocirc: "ô", ugrave: "ù", ucirc: "û", uuml: "ü", oelig: "œ",
  rsquo: "’", lsquo: "‘", laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—",
};

function decodeNamed(entity: string): string | undefined {
  if (ENTITIES[entity]) return ENTITIES[entity];
  // Majuscule accentuée (« &Eacute; ») : même entité, première lettre en capitale.
  const lower = ENTITIES[entity.toLowerCase()];
  return lower && entity[0] !== entity[0].toLowerCase() ? lower.toUpperCase() : undefined;
}

// Libellé Formio (qui peut contenir du HTML importé de Jotform) en texte brut.
export function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity[0] === "#") {
        const code = entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return decodeNamed(entity) ?? match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

// Nom d'étape lisible, ou null pour un titre vide ou un titre par défaut (« Panel », « Page 2 »).
export function groupName(value: unknown): string | null {
  const text = plainText(value);
  return text && !DEFAULT_TITLES.test(text) ? text : null;
}

function containerTitle(instance: MonoInstance): string | null {
  return groupName(typeOf(instance) === "fieldset" ? instance.component.legend : instance.component.title);
}

export function buildScreens(top: MonoInstance[]): ScreenModel {
  const screens: Screen[] = [];
  const containers: string[] = [];
  const extras: string[] = [];
  // Textes en attente de leur question, avec les conteneurs qui les portent.
  let pending: Array<{ instance: MonoInstance; chain: string[] }> = [];

  const attachToLast = (items: typeof pending) => {
    const last = screens[screens.length - 1];
    for (const item of items) {
      last.roots.push(item.instance);
      for (const id of item.chain) if (!last.containers.includes(id)) last.containers.push(id);
    }
  };

  const walk = (list: MonoInstance[] | undefined, chain: string[], groups: Array<string | null>) => {
    for (const instance of list ?? []) {
      if (!instance || typeof instance !== "object" || typeof instance.id !== "string") continue;
      const type = typeOf(instance);
      if (FLATTENED.has(type) && Array.isArray(instance.components)) {
        containers.push(instance.id);
        walk(instance.components, [...chain, instance.id], [...groups, containerTitle(instance)]);
        // Texte qui clôt le conteneur : il accompagne la dernière question de ce conteneur.
        const closing = pending.filter((item) => item.chain[item.chain.length - 1] === instance.id);
        if (closing.length && screens.length && screens[screens.length - 1].containers.includes(instance.id)) {
          attachToLast(closing);
          pending = pending.filter((item) => !closing.includes(item));
        }
        continue;
      }
      if (type === "button") {
        extras.push(instance.id);
        continue;
      }
      if (type === "hidden") continue;
      // Un widget statique accompagne la question qui le suit, comme un texte.
      if (TEXT.has(type) || isStaticLibraryComponent(instance.component)) {
        pending.push({ instance, chain });
        continue;
      }
      const screenContainers = [...chain];
      for (const item of pending) for (const id of item.chain) if (!screenContainers.includes(id)) screenContainers.push(id);
      screens.push({
        key: typeof instance.component.key === "string" && instance.component.key ? instance.component.key : instance.id,
        roots: [...pending.map((item) => item.instance), instance],
        question: instance,
        group: [...groups].reverse().find((g) => g) ?? null,
        containers: screenContainers,
      });
      pending = [];
    }
  };

  walk(top, [], []);
  if (pending.length) {
    if (screens.length) attachToLast(pending);
    else {
      const containerIds = [...new Set(pending.flatMap((item) => item.chain))];
      screens.push({ key: pending[0].instance.id, roots: pending.map((item) => item.instance), question: null, group: null, containers: containerIds });
    }
  }
  return { screens, containers, extras };
}

// Affiché pour le répondant : ni masqué par une condition (ou celle d'un parent), ni caché.
export const isShown = (instance: MonoInstance) => instance.visible !== false && instance.component.hidden !== true;

export const isAskable = (screen: Screen) => (screen.question ? isShown(screen.question) : screen.roots.some(isShown));

// Écran suivant à poser après `from` (-1 : le premier) ; null = plus de question, écran d'envoi.
export function nextIndex(screens: Screen[], from: number): number | null {
  for (let i = from + 1; i < screens.length; i += 1) if (isAskable(screens[i])) return i;
  return null;
}

// Écran précédent avant `from` (screens.length depuis l'écran d'envoi) ; null = aucun.
export function previousIndex(screens: Screen[], from: number): number | null {
  for (let i = Math.min(from, screens.length) - 1; i >= 0; i -= 1) if (isAskable(screens[i])) return i;
  return null;
}

// Rang de l'écran parmi les écrans posés ; le total compte l'écran d'envoi (« Dernière étape »).
export function positionOf(screens: Screen[], index: number | "review"): { position: number; total: number } {
  const askable = screens.map((screen, i) => (isAskable(screen) ? i : -1)).filter((i) => i >= 0);
  const total = askable.length + 1;
  if (index === "review") return { position: total, total };
  const rank = askable.filter((i) => i <= index).length;
  return { position: Math.max(rank, 1), total };
}

export const REVIEW_TITLE = "Vérifiez et envoyez";
export const REVIEW_PROGRESS = `Dernière étape · ${REVIEW_TITLE}`;
export const FALLBACK_TITLE = "Votre réponse";

export function progressText(position: number, total: number, group: string | null): string {
  return `Question ${position} sur ${total}${group ? ` · ${group}` : ""}`;
}

const isRequired = (component: MonoComponent) => {
  const required = component.validate?.required;
  return required === true || required === "true";
};

// Titre de l'écran (h1 qui reçoit le focus) : le libellé de la question, suivi de « (facultatif) »
// pour un champ simple non obligatoire. `fromLabel` : le libellé Formio est alors masqué
// visuellement (il reste le nom accessible du champ) pour ne pas l'afficher deux fois.
export function screenTitle(screen: Screen): { text: string; fromLabel: boolean } {
  const fallback = { text: screen.group ?? FALLBACK_TITLE, fromLabel: false };
  const question = screen.question;
  if (!question) return fallback;
  const type = typeOf(question);
  if (UNLABELLED.has(type)) return fallback;
  const label = plainText(question.component.label) || plainText(question.component.title);
  if (!label) return fallback;
  const single = question.component.input !== false && !GROUPS.has(type) && !Array.isArray(question.component.components);
  const optional = single && !isRequired(question.component) && !/facultatif/i.test(label);
  return { text: optional ? `${label} (facultatif)` : label, fromLabel: question.component.hideLabel !== true };
}

const selector = (id: string) => `[id="${id.replace(/["\\]/g, "\\$&")}"]`;

// Feuille de style de l'écran courant (index dans `screens`, ou « review » pour l'écran d'envoi).
export function screenStyle(model: ScreenModel, current: number | "review"): string {
  const screen = current === "review" ? null : model.screens[current];
  const hidden = new Set<string>(model.extras);
  model.screens.forEach((s, i) => {
    if (i !== current) for (const root of s.roots) hidden.add(root.id);
  });
  for (const id of model.containers) if (!screen?.containers.includes(id)) hidden.add(id);
  const rules: string[] = [];
  if (hidden.size) rules.push(`${[...hidden].map(selector).join(",")}{display:none!important}`);
  if (screen?.question && screenTitle(screen).fromLabel) {
    rules.push(
      `${selector(screen.question.id)}>label[ref="label"]{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}`,
    );
  }
  return rules.join("\n");
}
