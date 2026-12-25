// Validation serveur d'une soumission avec le moteur de Formio (@formio/core).
// Le navigateur valide aussi, mais seule cette étape fait foi : conditions d'affichage
// réévaluées, champs masqués vidés, champs requis et formats contrôlés.
//
// En mode saas, un schéma qui porte du code exécutable n'est JAMAIS évalué : assertSaasCodeFree
// refuse AVANT tout processSync, y compris pour une version déjà en base (le serveur est partagé
// entre espaces, et le code d'un schéma voit les secrets et les autres espaces). En self-hosted,
// aucun changement.

import { processSync, ProcessTargets, Utils } from "@formio/core";
import type { FormioComponent, FormioSchema } from "./jotform/import";
import { getMode, type Mode } from "./mode";
import { assertSaasCodeFree } from "./schema-code";
import { WIDGET_PIN_KEY, forEachComponent, resolveComponentWidget } from "./widgets/pinning";
import { LISTE_CLASSABLE_TYPE, estPermutation, listeClassableOptions, parseListeClassableOrdre } from "./liste-classable";
import { loadWidgetRegistry, type RegisteredWidget } from "./widgets/registry";
import { checkWidgetValue } from "./widgets/value-schema";

export type ValidationError = { path: string; message: string };

type ProcessError = {
  ruleName?: string;
  errorKeyOrMessage?: string;
  context?: { path?: string; component?: { key?: string; label?: string } };
};

export function validateSubmission(
  schema: FormioSchema,
  input: Record<string, unknown>,
  // Registre des widgets (injecté par les tests) ; par défaut celui de l'instance.
  registry?: RegisteredWidget[],
  // Mode de l'instance (celui de l'espace de la requête, passé par la route) ; défaut : getMode().
  mode: Mode = getMode(),
  // Versions épinglées des widgets de bibliothèque (ADR 0003), lues en base par l'appelant. Absentes,
  // un formulaire qui en contient est refusé (échec fermé).
  library: RegisteredWidget[] = [],
): { data: Record<string, unknown>; errors: ValidationError[] } {
  assertSaasCodeFree(schema, mode);
  // Copie profonde : le moteur modifie les données en place.
  const data = structuredClone(input);
  const errors: ProcessError[] = [];
  const context = {
    form: schema,
    submission: { data },
    data,
    components: schema.components,
    processors: ProcessTargets.submission,
    scope: { errors },
    config: { server: true },
  };
  // @formio/core ne publie pas de type précis pour ce contexte.
  processSync(context as never);
  context.processors = ProcessTargets.evaluator;
  processSync(context as never);

  // Contrôles propres à un module, faits avant celui du manifeste (qui ne les répète pas).
  const moduleErrors: ValidationError[] = [];
  return {
    data: context.data,
    errors: [
      ...errors.map((error) => ({
        path: error.context?.path ?? error.context?.component?.key ?? "",
        message: `${error.context?.component?.label ?? error.context?.path ?? "Champ"} : ${error.errorKeyOrMessage ?? error.ruleName ?? "invalide"}`,
      })),
      ...checkRowLimits(schema.components, context.data),
      ...moduleErrors,
      ...checkWidgetValues(schema.components, context.data, new Set(moduleErrors.map((error) => error.path)), library, registry),
    ],
  };
}

// Nombre maximal de lignes d'un tableau (`validate.maxLength`) : @formio/core n'applique cette règle
// qu'aux chaînes, et le navigateur se contente de masquer le bouton d'ajout.
function checkRowLimits(components: FormioComponent[], data: Record<string, unknown>): ValidationError[] {
  const errors: ValidationError[] = [];
  Utils.eachComponentData(components as never, data as never, (component, _data, row, path) => {
    if (component.type !== "datagrid" && component.type !== "editgrid") return;
    const limit = Number((component as unknown as FormioComponent & { validate?: { maxLength?: unknown } }).validate?.maxLength);
    const rows = (row as Record<string, unknown> | undefined)?.[component.key];
    if (!(limit > 0) || !Array.isArray(rows) || rows.length <= limit) return;
    errors.push({ path, message: `${String(component.label ?? component.key)} : ${limit} ligne${limit > 1 ? "s" : ""} au maximum` });
  });
  return errors;
}


// Widgets du registre (ADR 0002) : chaque composant widget résout la version qu'il a épinglée à
// la publication (pinning.ts) et sa valeur est validée contre le value.schema de CE manifeste,
// puis réduite aux seules clés déclarées — un widget ne glisse pas de données non déclarées dans
// la soumission. Échec fermé : une version épinglée absente du registre, ou un widget sous un
// conteneur qui imbrique les données (non pris en charge en v1), refuse la soumission.
function checkWidgetValues(
  components: FormioComponent[],
  data: Record<string, unknown>,
  alreadyInError: Set<string>,
  library: RegisteredWidget[],
  registry?: RegisteredWidget[],
): ValidationError[] {
  const errors: ValidationError[] = [];
  let widgets: RegisteredWidget[] | undefined;
  try {
    widgets = registry ?? loadWidgetRegistry();
  } catch {
    // Registre invalide : erreur de configuration signalée au chargement. Seuls les composants
    // épinglés en dépendent explicitement : ceux-là sont refusés ci-dessous.
    widgets = undefined;
  }
  forEachComponent(components, (component, nested) => {
    const label = String(component.label ?? component.key);
    if (!widgets) {
      if (component[WIDGET_PIN_KEY] !== undefined) errors.push({ path: component.key, message: `${label} : registre de widgets indisponible` });
      return;
    }
    const resolution = resolveComponentWidget(component, widgets, library);
    if (resolution.error) {
      errors.push({ path: component.key, message: `${label} : ${resolution.error}` });
      return;
    }
    if (!resolution.widget || alreadyInError.has(component.key)) return;
    const valueSchema = resolution.widget.manifest.value?.schema;
    if (!valueSchema) {
      // Widget statique : il n'a pas de réponse, une valeur envoyée sous sa clé est écartée.
      if (!nested) delete data[component.key];
      return;
    }
    if (nested) {
      errors.push({ path: component.key, message: `${label} : widget non pris en charge dans un conteneur de données` });
      return;
    }
    const value = data[component.key];
    if (value === undefined || value === null || value === "") return;
    const checked = checkWidgetValue(valueSchema, value);
    if (checked.errors.length > 0) {
      errors.push({ path: component.key, message: `${label} : ${checked.errors.join(", ")}` });
    } else if (resolution.widget.type === LISTE_CLASSABLE_TYPE && !ordreListeValide(component, checked.value)) {
      // Liste classable : l'ordre doit être une permutation des options réglées (le value.schema
      // ne connaît pas les options du formulaire) ; une option inconnue ou manquante est refusée.
      errors.push({ path: component.key, message: `${label} : ordre invalide (options inconnues ou manquantes)` });
    } else {
      data[component.key] = checked.value;
    }
  });
  return errors;
}

function ordreListeValide(component: FormioComponent, value: unknown): boolean {
  const ordre = parseListeClassableOrdre(value);
  return ordre !== null && estPermutation(ordre, listeClassableOptions(component as Record<string, unknown>));
}
