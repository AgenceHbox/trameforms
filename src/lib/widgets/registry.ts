// Registre des widgets autorisés d'une instance Trameforms (ADR 0002).
//
// Le registre est un fichier versionné, revu dans Git : widgets/registry.json. Il liste les
// widgets que l'instance accepte, UNE ENTRÉE PAR VERSION (id, version exacte, type de composant
// Formio, chemin du manifeste widgets/<id>/<version>/widget.json). Une version reste au registre
// tant qu'une FormVersion publiée l'épingle (voir pinning.ts) : un formulaire publié se rend et se
// valide toujours avec la version qu'il a figée, jamais avec la plus récente.
//
// Il ne contient aucun secret : sa forme stricte (clés fermées) le garantit, et les clés
// publiques de navigateur (ex. Google Maps) vivent dans les réglages du composant, dans le
// schéma du formulaire — jamais ici.
//
// Les manifestes sont importés statiquement : ajouter une version au registre exige son
// manifeste dans WIDGET_MANIFEST_SOURCES, donc une revue du code et du manifeste ensemble.

import registryJson from "../../../widgets/registry.json";
import adresse100Json from "../../../widgets/hbox.adresse/1.0.0/widget.json";
import adresse110Json from "../../../widgets/hbox.adresse/1.1.0/widget.json";
import carte100Json from "../../../widgets/hbox.carte/1.0.0/widget.json";
import carte110Json from "../../../widgets/hbox.carte/1.1.0/widget.json";
import geocomplete100Json from "../../../widgets/hbox.geocomplete/1.0.0/widget.json";
import geocomplete110Json from "../../../widgets/hbox.geocomplete/1.1.0/widget.json";
import listeClassable100Json from "../../../widgets/hbox.liste-classable/1.0.0/widget.json";
import signature100Json from "../../../widgets/hbox.signature/1.0.0/widget.json";
import { contractAccepted, parseWidgetManifest, type WidgetManifest } from "./manifest";

export type RegisteredWidget = {
  id: string;
  version: string;
  // Type du composant Formio dans les schémas (commun à toutes les versions d'un widget).
  type: string;
  manifeste: string;
  // Module extra : proposé dans les palettes seulement si l'instance l'active (voir extras.ts).
  extra?: boolean;
  // Widget de bibliothèque (ADR 0003) : version lue en base, jamais dans widgets/registry.json.
  // `hostedUrl` : adresse https du widget hébergé ailleurs, null si sa source est en base.
  library?: { versionId: string; hostedUrl: string | null };
  manifest: WidgetManifest;
};

// Clé « id@version » d'une version de widget.
export const widgetRef = (id: string, version: string) => `${id}@${version}`;

export const WIDGET_MANIFEST_SOURCES: Record<string, unknown> = {
  [widgetRef("hbox.adresse", "1.0.0")]: adresse100Json,
  [widgetRef("hbox.adresse", "1.1.0")]: adresse110Json,
  [widgetRef("hbox.carte", "1.0.0")]: carte100Json,
  [widgetRef("hbox.carte", "1.1.0")]: carte110Json,
  [widgetRef("hbox.geocomplete", "1.0.0")]: geocomplete100Json,
  [widgetRef("hbox.geocomplete", "1.1.0")]: geocomplete110Json,
  [widgetRef("hbox.liste-classable", "1.0.0")]: listeClassable100Json,
  [widgetRef("hbox.signature", "1.0.0")]: signature100Json,
};

const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/;
const FORMIO_TYPE_PATTERN = /^[a-z][a-zA-Z0-9]*$/;
const MANIFEST_PATH_PATTERN = /^widgets\/[a-z0-9.-]+\/\d+\.\d+\.\d+\/widget\.json$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Ordre semver (x.y.z numériques uniquement, comme le contrat l'impose).
export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

export function parseWidgetRegistry(
  raw: unknown,
  sources: Record<string, unknown> = WIDGET_MANIFEST_SOURCES,
): { widgets?: RegisteredWidget[]; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(raw)) return { errors: ["registre : objet JSON attendu"] };
  for (const key of Object.keys(raw)) {
    if (key !== "version" && key !== "widgets") errors.push(`registre : clé inconnue « ${key} »`);
  }
  if (raw.version !== 1) errors.push("registre : « version » doit valoir 1");
  if (!Array.isArray(raw.widgets)) return { errors: [...errors, "registre : « widgets » doit être un tableau"] };

  const widgets: RegisteredWidget[] = [];
  const refs = new Set<string>();
  // Un type Formio appartient à un seul widget ; toutes ses versions le partagent.
  const typeOwner = new Map<string, string>();
  const idType = new Map<string, string>();
  raw.widgets.forEach((entry, index) => {
    const where = `widgets[${index}]`;
    if (!isRecord(entry)) {
      errors.push(`${where} : objet attendu`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!["id", "version", "type", "manifeste", "extra"].includes(key)) errors.push(`${where} : clé inconnue « ${key} »`);
    }
    const { id, version, type, manifeste, extra } = entry;
    if (typeof id !== "string" || id.length === 0) errors.push(`${where} : « id » est requis`);
    if (typeof version !== "string" || !SEMVER_PATTERN.test(version)) errors.push(`${where} : « version » doit être un semver x.y.z`);
    if (typeof type !== "string" || !FORMIO_TYPE_PATTERN.test(type)) {
      errors.push(`${where} : « type » doit être un type de composant Formio (camelCase commençant par une minuscule)`);
    }
    if (typeof manifeste !== "string" || !MANIFEST_PATH_PATTERN.test(manifeste)) {
      errors.push(`${where} : « manifeste » doit être un chemin « widgets/<id>/<version>/widget.json » (relatif, sans remontée)`);
    }
    if (extra !== undefined && typeof extra !== "boolean") errors.push(`${where} : « extra » doit être un booléen`);
    if (errors.some((error) => error.startsWith(where))) return;
    const ref = widgetRef(id as string, version as string);
    if (refs.has(ref)) errors.push(`${where} : « ${ref} » est déjà au registre`);
    const owner = typeOwner.get(type as string);
    if (owner !== undefined && owner !== id) errors.push(`${where} : le type Formio « ${type} » est déjà pris par « ${owner} »`);
    const knownType = idType.get(id as string);
    if (knownType !== undefined && knownType !== type) {
      errors.push(`${where} : « ${id} » est déjà au registre avec le type « ${knownType} » (un type par widget)`);
    }
    refs.add(ref);
    typeOwner.set(type as string, id as string);
    idType.set(id as string, type as string);
    if (errors.some((error) => error.startsWith(where))) return;

    const source = sources[ref];
    if (source === undefined) {
      errors.push(`${where} : aucun manifeste embarqué pour « ${ref} » (WIDGET_MANIFEST_SOURCES)`);
      return;
    }
    const parsed = parseWidgetManifest(source);
    if (!parsed.manifest) {
      errors.push(`${where} : manifeste de « ${ref} » invalide — ${parsed.errors.join(" ; ")}`);
      return;
    }
    if (parsed.manifest.runtime === "iframe") errors.push(`${where} : un widget « iframe » vit dans la bibliothèque (ADR 0003), pas au registre`);
    if (parsed.manifest.id !== id) errors.push(`${where} : le manifeste déclare l'id « ${parsed.manifest.id} », pas « ${id} »`);
    if (parsed.manifest.version !== version) {
      errors.push(`${where} : le manifeste déclare la version ${parsed.manifest.version}, pas ${version}`);
    }
    if (!contractAccepted(parsed.manifest.contractVersion)) {
      errors.push(`${where} : « ${id} » exige le contrat ${parsed.manifest.contractVersion}, plus récent que celui de l'instance`);
    }
    if (manifeste !== `widgets/${id}/${version}/widget.json`) {
      errors.push(`${where} : « manifeste » doit pointer widgets/${id}/${version}/widget.json`);
    }
    widgets.push({ id: id as string, version: version as string, type: type as string, manifeste: manifeste as string, ...(extra === true ? { extra } : {}), manifest: parsed.manifest });
  });

  if (errors.length > 0) return { errors };
  return { widgets, errors };
}

let cache: RegisteredWidget[] | undefined;

// Registre de l'instance, validé à la première lecture. Une entrée invalide est une erreur de
// configuration : l'appelant décide (échec au démarrage côté serveur, formulaire dégradé côté
// navigateur) plutôt qu'un rendu silencieusement faux.
export function loadWidgetRegistry(): RegisteredWidget[] {
  if (!cache) {
    const { widgets, errors } = parseWidgetRegistry(registryJson);
    if (!widgets) throw new Error(`Registre de widgets invalide (widgets/registry.json) : ${errors.join(" ; ")}`);
    cache = widgets;
  }
  return cache;
}

// Une version au statut « specification » est au registre mais pas encore revue (import d'un
// paquet, voir package.ts) : elle n'apparaît pas dans la palette du builder, aucune publication
// ne l'épingle et aucun formulaire ne se rend ni ne se valide avec elle. Elle passe à « actif »
// (statut absent = actif, comme les manifestes v1 historiques) par un commit revu, et devient
// alors immuable comme toute version épinglable.
export const isWidgetReviewed = (widget: Pick<RegisteredWidget, "manifest">) => widget.manifest.status !== "specification";

const versionsOfType = (type: string, registry: RegisteredWidget[]) =>
  registry
    .filter((widget) => widget.type === type && isWidgetReviewed(widget))
    .sort((a, b) => compareSemver(a.version, b.version));

// Version revue la plus récente d'un type : celle qu'épingle une nouvelle publication.
export function latestWidgetByType(type: string, registry: RegisteredWidget[] = loadWidgetRegistry()) {
  return versionsOfType(type, registry).at(-1);
}

// Version revue la plus ancienne d'un type : celle des schémas publiés avant l'épinglage (contrat
// v1 livré avec les versions 1.0.0), qui n'ont pas de référence « widget ».
export function baselineWidgetByType(type: string, registry: RegisteredWidget[] = loadWidgetRegistry()) {
  return versionsOfType(type, registry)[0];
}

export function widgetByRef(id: string, version: string, registry: RegisteredWidget[] = loadWidgetRegistry()) {
  return registry.find((widget) => widget.id === id && widget.version === version);
}

// Vrai pour tout type déclaré au registre, revu ou non : un composant d'un type en
// « specification » est un widget, qu'on refuse de publier ou de rendre (échec fermé).
export function isWidgetType(type: string, registry: RegisteredWidget[] = loadWidgetRegistry()) {
  return registry.some((widget) => widget.type === type);
}
